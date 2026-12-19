package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.web.dto.EntryRequest;
import com.savings.tracker.web.dto.EntryResponse;
import com.savings.tracker.web.dto.SummaryResponse;
import jakarta.persistence.EntityNotFoundException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.TestPropertySource;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * Integration-style tests for {@link EntryService}: CRUD, database-side
 * filtering/pagination, currency conversion and the aggregated summary.
 *
 * <p>Runs against an in-memory H2 database with a mocked {@link CurrencyService}
 * (EUR = 1, USD = 2) so no network access is required.
 */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:entry-service-test;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
class EntryServiceTest {

    @Autowired
    private EntryService service;

    @Autowired
    private EntryRepository repository;

    @MockBean
    private CurrencyService currencyService;

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        when(currencyService.rateFor(anyString())).thenReturn(BigDecimal.ONE);
        when(currencyService.rateFor("USD")).thenReturn(new BigDecimal("2"));
        when(currencyService.toEur(any(), any())).thenAnswer(invocation -> {
            BigDecimal amount = invocation.getArgument(0);
            BigDecimal rate = invocation.getArgument(1);
            return rate == null || rate.signum() == 0
                    ? amount.setScale(4, RoundingMode.HALF_UP)
                    : amount.divide(rate, 4, RoundingMode.HALF_UP);
        });
    }

    /** Verifies newest-first ordering, every filter combination, limit clamping and the no-match case. */
    @Test
    void listsNewestFirstWithFiltersAndLimit() {
        create(LocalDate.of(2025, 1, 10), EntryType.EXPENSE, ExpenseCategory.GROCERIES, "10", "EUR");
        create(LocalDate.of(2025, 2, 5), EntryType.INCOME, null, "100", "EUR");
        create(LocalDate.of(2025, 3, 1), EntryType.EXPENSE, ExpenseCategory.RENT, "500", "EUR");
        create(LocalDate.of(2025, 2, 20), EntryType.EXPENSE, ExpenseCategory.TRANSPORT, "20", "EUR");

        List<String> allDates = service.list(null, null, null, 100).stream()
                .map(EntryResponse::date).map(LocalDate::toString).toList();
        assertEquals(List.of("2025-03-01", "2025-02-20", "2025-02-05", "2025-01-10"), allDates);

        assertEquals(2, service.list(null, null, null, 2).size());
        assertEquals("2025-03-01", service.list(null, null, null, 2).get(0).date().toString());
        assertEquals(1, service.list(null, null, null, 0).size(), "limit below 1 is clamped to 1");
        assertEquals(4, service.list(null, null, null, 5000).size(), "limit above 1000 is capped");

        List<EntryResponse> income = service.list(EntryType.INCOME, null, null, 100);
        assertEquals(1, income.size());
        assertEquals(EntryType.INCOME, income.get(0).type());

        List<EntryResponse> february = service.list(null,
                LocalDate.of(2025, 2, 1), LocalDate.of(2025, 2, 28), 100);
        assertEquals(List.of("2025-02-20", "2025-02-05"),
                february.stream().map(e -> e.date().toString()).toList());

        assertEquals(List.of("2025-02-05"),
                service.list(EntryType.INCOME, LocalDate.of(2025, 2, 1), LocalDate.of(2025, 2, 28), 100)
                        .stream().map(e -> e.date().toString()).toList());

        assertEquals(List.of("2025-03-01"),
                service.list(EntryType.EXPENSE, LocalDate.of(2025, 2, 21), null, 100)
                        .stream().map(e -> e.date().toString()).toList());

        assertEquals(List.of("2025-01-10"),
                service.list(null, null, LocalDate.of(2025, 1, 31), 100)
                        .stream().map(e -> e.date().toString()).toList());

        assertEquals(0, service.list(EntryType.INCOME, LocalDate.of(2030, 1, 1), null, 100).size());
    }

    /** Checks that the grouped database query produces the same totals as a full per-entry sum. */
    @Test
    void summaryAggregatesIncomeExpensesAndCategories() {
        create(LocalDate.of(2025, 1, 1), EntryType.INCOME, null, "1000", "EUR");
        create(LocalDate.of(2025, 1, 2), EntryType.INCOME, null, "50", "EUR");
        create(LocalDate.of(2025, 1, 3), EntryType.EXPENSE, ExpenseCategory.RENT, "500", "EUR");
        create(LocalDate.of(2025, 1, 4), EntryType.EXPENSE, ExpenseCategory.GROCERIES, "100", "EUR");
        create(LocalDate.of(2025, 1, 5), EntryType.EXPENSE, ExpenseCategory.GROCERIES, "50", "EUR");
        create(LocalDate.of(2025, 1, 6), EntryType.EXPENSE, ExpenseCategory.TRANSPORT, "20", "USD");

        SummaryResponse summary = service.summary();
        assertEquals(new BigDecimal("1050.00"), summary.income());
        assertEquals(new BigDecimal("660.00"), summary.expenses());
        assertEquals(new BigDecimal("390.00"), summary.net());
        assertEquals(new BigDecimal("500.00"), summary.expensesByCategory().get(ExpenseCategory.RENT));
        assertEquals(new BigDecimal("150.00"), summary.expensesByCategory().get(ExpenseCategory.GROCERIES));
        assertEquals(new BigDecimal("10.00"), summary.expensesByCategory().get(ExpenseCategory.TRANSPORT));
        assertEquals(new BigDecimal("0.00"), summary.expensesByCategory().get(ExpenseCategory.OTHER));
    }

    /** An empty table returns zero totals with every category present. */
    @Test
    void summaryOfEmptyDatabaseIsZeroFilled() {
        SummaryResponse summary = service.summary();
        assertEquals(new BigDecimal("0.00"), summary.income());
        assertEquals(new BigDecimal("0.00"), summary.expenses());
        assertEquals(new BigDecimal("0.00"), summary.net());
        assertEquals(ExpenseCategory.values().length, summary.expensesByCategory().size());
        summary.expensesByCategory().values().forEach(value ->
                assertEquals(new BigDecimal("0.00"), value));
    }

    /** Covers creation with foreign currency, income category stripping, updates and deletion. */
    @Test
    void createUpdateAndDeleteLifecycle() {
        EntryResponse created = service.create(new EntryRequest(
                LocalDate.of(2025, 5, 1), EntryType.EXPENSE, ExpenseCategory.TRANSPORT,
                new BigDecimal("25"), "usd", "train"));
        assertEquals("USD", created.currency());
        assertEquals(0, new BigDecimal("2").compareTo(created.exchangeRate()));
        assertEquals(0, new BigDecimal("12.5").compareTo(created.amountEur()));
        assertEquals("train", created.note());

        EntryResponse updated = service.update(created.id(), new EntryRequest(
                LocalDate.of(2025, 5, 2), EntryType.INCOME, ExpenseCategory.RENT,
                new BigDecimal("99"), "", null));
        assertEquals(EntryType.INCOME, updated.type());
        assertNull(updated.category(), "income entries never keep a category");
        assertEquals("EUR", updated.currency(), "blank currency defaults to EUR");
        assertEquals(0, new BigDecimal("99").compareTo(updated.amountEur()));

        service.delete(updated.id());
        assertEquals(1, repository.count(), "delete keeps a tombstone row so it can sync");
        assertTrue(repository.findById(updated.id()).orElseThrow().isDeleted());
        assertEquals(0, service.list(null, null, null, 100).size(), "tombstones are hidden from lists");
        assertEquals(new BigDecimal("0.00"), service.summary().net(), "tombstones are excluded from totals");
        assertThrows(EntityNotFoundException.class, () -> service.get(updated.id()));
        assertThrows(EntityNotFoundException.class, () -> service.delete(updated.id()));
        assertThrows(EntityNotFoundException.class, () -> service.update(updated.id(), new EntryRequest(
                LocalDate.of(2025, 5, 2), EntryType.INCOME, null,
                new BigDecimal("1"), "EUR", null)));
    }

    /** Validation rules: expenses need a category and currencies must be three letters. */
    @Test
    void rejectsInvalidEntries() {
        assertThrows(IllegalArgumentException.class, () -> service.create(new EntryRequest(
                LocalDate.of(2025, 1, 1), EntryType.EXPENSE, null,
                new BigDecimal("10"), "EUR", null)));
        assertThrows(IllegalArgumentException.class, () -> service.create(new EntryRequest(
                LocalDate.of(2025, 1, 1), EntryType.INCOME, null,
                new BigDecimal("10"), "EURO", null)));
        assertEquals("EUR", service.normalizeCurrency(null));
        assertEquals("USD", service.normalizeCurrency(" usd "));
    }

    /** Entries are ordered by date and persisted with their original fields intact. */
    @Test
    void createdEntryIsPersisted() {
        create(LocalDate.of(2025, 7, 4), EntryType.INCOME, null, "12.3456", "EUR");
        Entry stored = repository.findAll().get(0);
        assertEquals(new BigDecimal("12.3456"), stored.getAmount());
        assertEquals(new BigDecimal("12.3456"), stored.getAmountEur());
        assertEquals("EUR", stored.getCurrency());
        assertEquals(EntryType.INCOME, stored.getType());
    }

    private EntryResponse create(LocalDate date, EntryType type, ExpenseCategory category,
                                 String amount, String currency) {
        return service.create(new EntryRequest(date, type, category,
                new BigDecimal(amount), currency, null));
    }
}
