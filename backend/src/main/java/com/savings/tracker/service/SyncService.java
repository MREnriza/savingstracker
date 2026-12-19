package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.web.dto.SyncEntry;
import com.savings.tracker.web.dto.SyncRequest;
import com.savings.tracker.web.dto.SyncResponse;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Two-way synchronisation between the desktop backend and the Android app.
 *
 * <p>Entries are matched by their stable {@code syncId} and merged with
 * last-write-wins on the device-generated {@code updatedAt}: the newer version
 * replaces the older one, and on equal timestamps the server copy is kept (the
 * client applies the same rule, so both sides converge). Deletions travel as
 * tombstones ({@code deleted = true}). Stored amounts are copied verbatim -
 * sync never reconverts currencies - so historical EUR values are preserved.
 *
 * <p>Each request is a full-state exchange: the client uploads everything it
 * knows and receives everything the server knows. That keeps the protocol
 * idempotent and free of cursors or clock assumptions.
 */
@Service
@Transactional
public class SyncService {

    /** Upper bound for one exchange, well beyond a personal dataset. */
    private static final int MAX_ENTRIES = 20_000;
    private static final int MAX_SYNC_ID_LENGTH = 64;
    private static final int MAX_NOTE_LENGTH = 255;
    private static final Pattern CURRENCY_CODE = Pattern.compile("[A-Z]{3}");

    private final EntryRepository repository;

    public SyncService(EntryRepository repository) {
        this.repository = repository;
    }

    /**
     * Merges the client dataset into the server one and returns the full
     * server state afterwards.
     *
     * @param request client entries (tombstones included) and optional mode
     * @return merged dataset plus counts of applied and skipped entries
     */
    public SyncResponse sync(SyncRequest request) {
        List<SyncEntry> incoming = request == null || request.entries() == null
                ? List.of() : request.entries();
        if (incoming.size() > MAX_ENTRIES) {
            throw new IllegalArgumentException("Too many entries in one sync request");
        }
        boolean overwrite = request != null && "overwrite".equalsIgnoreCase(request.mode());
        int applied = 0;
        int skipped = 0;

        if (overwrite) {
            // Clean bootstrap: the server dataset is replaced by the client's.
            // A bulk delete runs immediately, unlike deleteAll() whose deletes
            // would be flushed after the inserts and trip the sync_id unique index.
            repository.deleteAllInBatch();
            for (SyncEntry entry : incoming) {
                try {
                    insert(entry, validate(entry));
                    applied++;
                } catch (RuntimeException ex) {
                    skipped++;
                }
            }
        } else {
            Map<String, Entry> bySyncId = new HashMap<>();
            for (Entry stored : repository.findAll()) {
                if (stored.getSyncId() != null) {
                    bySyncId.put(stored.getSyncId(), stored);
                }
            }
            for (SyncEntry entry : incoming) {
                try {
                    if (merge(entry, bySyncId)) {
                        applied++;
                    }
                } catch (RuntimeException ex) {
                    skipped++;
                }
            }
        }

        List<SyncEntry> all = repository.findAll().stream().map(SyncEntry::from).toList();
        return new SyncResponse(all, Instant.now(), applied, skipped);
    }

    /** Inserts one incoming entry; the caller has already validated it. */
    private Entry insert(SyncEntry in, Validated validated) {
        Entry entry = new Entry();
        entry.setSyncId(validated.syncId());
        entry.setCreatedAt(in.createdAt());
        copy(entry, in, validated);
        return repository.save(entry);
    }

    /**
     * Applies one incoming entry with last-write-wins.
     *
     * @return true when the entry was inserted or replaced a newer server copy
     */
    private boolean merge(SyncEntry in, Map<String, Entry> bySyncId) {
        Validated validated = validate(in);
        Entry stored = bySyncId.get(validated.syncId());
        if (stored == null) {
            Entry created = insert(in, validated);
            bySyncId.put(validated.syncId(), created);
            return true;
        }
        if (in.updatedAt().isAfter(stored.getUpdatedAt())) {
            copy(stored, in, validated);
            return true;
        }
        return false;
    }

    /** Normalised and range-checked fields of one incoming entry. */
    private record Validated(String syncId, ExpenseCategory category, String currency, boolean deleted) {
    }

    /**
     * Checks one incoming entry against the same rules as the REST API.
     *
     * @throws IllegalArgumentException if any field is missing or out of range
     */
    private Validated validate(SyncEntry in) {
        if (in == null) {
            throw new IllegalArgumentException("Missing entry");
        }
        String syncId = in.syncId() == null ? "" : in.syncId().trim();
        if (syncId.isEmpty() || syncId.length() > MAX_SYNC_ID_LENGTH) {
            throw new IllegalArgumentException("Invalid sync id");
        }
        if (in.date() == null) {
            throw new IllegalArgumentException("Invalid date");
        }
        if (in.type() == null) {
            throw new IllegalArgumentException("Invalid entry type");
        }
        ExpenseCategory category = in.type() == EntryType.EXPENSE ? in.category() : null;
        if (in.type() == EntryType.EXPENSE && category == null) {
            throw new IllegalArgumentException("Expenses need a category");
        }
        if (in.amount() == null || in.amount().signum() <= 0) {
            throw new IllegalArgumentException("Amount must be positive");
        }
        String currency = in.currency() == null ? "EUR" : in.currency().trim().toUpperCase(Locale.ROOT);
        if (currency.isEmpty()) {
            currency = "EUR";
        }
        if (!CURRENCY_CODE.matcher(currency).matches()) {
            throw new IllegalArgumentException("Currency must be a 3-letter ISO code");
        }
        if (in.exchangeRate() == null || in.exchangeRate().signum() <= 0) {
            throw new IllegalArgumentException("Invalid exchange rate");
        }
        if (in.amountEur() == null || in.amountEur().signum() < 0) {
            throw new IllegalArgumentException("Invalid EUR amount");
        }
        if (in.note() != null && in.note().length() > MAX_NOTE_LENGTH) {
            throw new IllegalArgumentException("Note must be at most 255 characters");
        }
        if (in.createdAt() == null || in.updatedAt() == null) {
            throw new IllegalArgumentException("Missing timestamps");
        }
        return new Validated(syncId, category, currency, Boolean.TRUE.equals(in.deleted()));
    }

    /** Copies all payload values onto an entity, keeping amounts as sent. */
    private void copy(Entry entry, SyncEntry in, Validated validated) {
        entry.setDate(in.date());
        entry.setType(in.type());
        entry.setCategory(validated.category());
        entry.setAmount(in.amount().setScale(4, RoundingMode.HALF_UP));
        entry.setCurrency(validated.currency());
        entry.setExchangeRate(in.exchangeRate().setScale(8, RoundingMode.HALF_UP));
        entry.setAmountEur(in.amountEur().setScale(4, RoundingMode.HALF_UP));
        entry.setNote(in.note());
        entry.setDeleted(validated.deleted());
        entry.setUpdatedAt(in.updatedAt());
    }
}
