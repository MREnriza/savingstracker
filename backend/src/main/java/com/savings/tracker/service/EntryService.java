package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.repo.GroupTotal;
import com.savings.tracker.web.dto.EntryRequest;
import com.savings.tracker.web.dto.EntryResponse;
import com.savings.tracker.web.dto.SummaryResponse;
import jakarta.persistence.EntityNotFoundException;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Business logic for entries: CRUD, currency normalisation and EUR conversion,
 * and the aggregated summary used by the dashboard.
 *
 * <p>All write operations run in a transaction. Every entry stores the
 * converted EUR amount at creation/update time, so later exchange-rate changes
 * never alter historical totals. Reads are pushed down to the database: listing
 * filters/sorts/limits in SQL and the summary is a single grouped aggregate
 * query, so neither loads the full table into memory.
 */
@Service
@Transactional
public class EntryService {

    /** Three ASCII letters, e.g. {@code EUR} or {@code USD}. */
    private static final Pattern CURRENCY_CODE = Pattern.compile("[A-Z]{3}");

    /** Newest first, with deterministic tie-breakers on creation time and id. */
    private static final Sort NEWEST_FIRST = Sort.by(
            Sort.Order.desc("date"), Sort.Order.desc("createdAt"), Sort.Order.desc("id"));

    private final EntryRepository repository;
    private final CurrencyService currencyService;

    public EntryService(EntryRepository repository, CurrencyService currencyService) {
        this.repository = repository;
        this.currencyService = currencyService;
    }

    /**
     * Lists entries newest first, optionally filtered by type and date range.
     *
     * <p>Filtering, ordering and the row limit are applied by the database
     * (using the specification API and a single ordered query), so the work is
     * proportional to the number of returned rows rather than the table size.
     *
     * @param type  optional entry type filter
     * @param from  optional inclusive start date
     * @param to    optional inclusive end date
     * @param limit maximum number of results (clamped to 1–1000)
     * @return matching entries as response DTOs
     */
    @Transactional(readOnly = true)
    public List<EntryResponse> list(EntryType type, LocalDate from, LocalDate to, int limit) {
        int capped = Math.max(1, Math.min(limit, 1000));
        Specification<Entry> filter = (root, query, cb) -> cb.isFalse(root.get("deleted"));
        if (type != null) {
            filter = filter.and((root, query, cb) -> cb.equal(root.get("type"), type));
        }
        if (from != null) {
            filter = filter.and((root, query, cb) -> cb.greaterThanOrEqualTo(root.get("date"), from));
        }
        if (to != null) {
            filter = filter.and((root, query, cb) -> cb.lessThanOrEqualTo(root.get("date"), to));
        }
        List<Entry> rows = repository.findBy(filter,
                query -> query.sortBy(NEWEST_FIRST).limit(capped).all());
        return rows.stream().map(EntryResponse::from).toList();
    }

    /**
     * Creates a new entry from the request, converting foreign currency to EUR.
     *
     * @param request validated entry payload
     * @return the persisted entry
     */
    public EntryResponse create(EntryRequest request) {
        Entry entry = new Entry();
        apply(entry, request);
        return EntryResponse.from(repository.save(entry));
    }

    /**
     * Overwrites an existing entry with the request values.
     *
     * @param id      identifier of the entry to update
     * @param request validated entry payload
     * @return the updated entry
     * @throws jakarta.persistence.EntityNotFoundException if the entry does not exist
     */
    public EntryResponse update(Long id, EntryRequest request) {
        Entry entry = get(id);
        apply(entry, request);
        entry.touch();
        return EntryResponse.from(repository.save(entry));
    }

    /**
     * Soft-deletes an entry by id: it is flagged as deleted (a sync tombstone)
     * instead of being removed, so the deletion reaches the other device on the
     * next sync. Hidden from lists, totals and exports immediately.
     *
     * @throws jakarta.persistence.EntityNotFoundException if the entry does not exist
     */
    public void delete(Long id) {
        Entry entry = get(id);
        entry.setDeleted(true);
        entry.touch();
    }

    /**
     * Loads a live (non-deleted) entry or throws when it is missing.
     */
    public Entry get(Long id) {
        return repository.findById(id)
                .filter(entry -> !entry.isDeleted())
                .orElseThrow(() -> new EntityNotFoundException("Entry " + id + " not found"));
    }

    /**
     * Copies request values onto an entity and resolves the currency rate.
     *
     * @throws IllegalArgumentException if an expense has no category
     */
    public void apply(Entry entry, EntryRequest request) {
        if (request.type() == EntryType.EXPENSE && request.category() == null) {
            throw new IllegalArgumentException("Expenses need a category");
        }
        String currency = normalizeCurrency(request.currency());
        BigDecimal rate = currencyService.rateFor(currency);
        BigDecimal amount = request.amount().setScale(4, RoundingMode.HALF_UP);

        entry.setDate(request.date() != null ? request.date() : LocalDate.now());
        entry.setType(request.type());
        entry.setCategory(request.type() == EntryType.EXPENSE ? request.category() : null);
        entry.setAmount(amount);
        entry.setCurrency(currency);
        entry.setExchangeRate(rate);
        entry.setAmountEur(currencyService.toEur(amount, rate));
        entry.setNote(request.note());
    }

    /**
     * Normalises a currency input to an uppercase three-letter code, defaulting
     * blank values to EUR.
     *
     * @throws IllegalArgumentException if the code is not three ASCII letters
     */
    public String normalizeCurrency(String raw) {
        if (raw == null || raw.isBlank()) {
            return "EUR";
        }
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (!CURRENCY_CODE.matcher(code).matches()) {
            throw new IllegalArgumentException("Currency must be a 3-letter ISO code");
        }
        return code;
    }

    /**
     * Computes EUR totals over all entries: total income, total expenses,
     * net saved ({@code income - expenses}) and expenses per category.
     *
     * <p>The sum is performed in the database as a single grouped query that
     * returns at most five rows (one per type/category combination), so this is
     * O(1) in Java regardless of how many entries exist.
     *
     * @return rounded summary with all four categories present
     */
    @Transactional(readOnly = true)
    public SummaryResponse summary() {
        Map<ExpenseCategory, BigDecimal> byCategory = new EnumMap<>(ExpenseCategory.class);
        for (ExpenseCategory category : ExpenseCategory.values()) {
            byCategory.put(category, BigDecimal.ZERO);
        }

        BigDecimal income = BigDecimal.ZERO;
        BigDecimal expenses = BigDecimal.ZERO;

        for (GroupTotal group : repository.sumByTypeAndCategory()) {
            BigDecimal value = group.total() == null ? BigDecimal.ZERO : group.total();
            if (group.type() == EntryType.INCOME) {
                income = income.add(value);
            } else {
                expenses = expenses.add(value);
                if (group.category() != null) {
                    byCategory.merge(group.category(), value, BigDecimal::add);
                }
            }
        }

        Map<ExpenseCategory, BigDecimal> scaled = new EnumMap<>(ExpenseCategory.class);
        byCategory.forEach((key, value) -> scaled.put(key, value.setScale(2, RoundingMode.HALF_UP)));

        return new SummaryResponse(
                income.setScale(2, RoundingMode.HALF_UP),
                expenses.setScale(2, RoundingMode.HALF_UP),
                income.subtract(expenses).setScale(2, RoundingMode.HALF_UP),
                scaled
        );
    }
}
