package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.web.dto.SyncEntry;
import com.savings.tracker.web.dto.SyncRequest;
import com.savings.tracker.web.dto.SyncResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.TestPropertySource;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * Integration-style tests for {@link SyncService}: last-write-wins merging,
 * tombstone propagation, the overwrite bootstrap mode and validation.
 *
 * <p>Runs against an in-memory H2 database with a mocked {@link CurrencyService}
 * so no network access is required.
 */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:sync-service-test;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
class SyncServiceTest {

    private static final Instant CREATED = Instant.parse("2025-01-01T00:00:00Z");
    private static final Instant T1 = Instant.parse("2025-01-02T10:00:00Z");
    private static final Instant T2 = Instant.parse("2025-01-03T10:00:00Z");

    @Autowired
    private SyncService service;

    @Autowired
    private EntryService entryService;

    @Autowired
    private EntryRepository repository;

    @MockBean
    private CurrencyService currencyService;

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        when(currencyService.rateFor(anyString())).thenReturn(BigDecimal.ONE);
    }

    private SyncEntry entry(String syncId, String amount, Instant updatedAt, boolean deleted) {
        return new SyncEntry(syncId, LocalDate.of(2025, 1, 15), EntryType.EXPENSE,
                ExpenseCategory.GROCERIES, new BigDecimal(amount), "EUR", BigDecimal.ONE,
                new BigDecimal(amount), "note", CREATED, updatedAt, deleted);
    }

    private SyncResponse sync(SyncEntry... entries) {
        return service.sync(new SyncRequest(List.of(entries), null));
    }

    @Test
    void insertsNewEntriesAndReturnsTheFullState() {
        SyncResponse response = sync(entry("a", "10", T1, false));

        assertEquals(1, response.applied());
        assertEquals(0, response.skipped());
        assertEquals(1, response.entries().size());
        Entry stored = repository.findAll().get(0);
        assertEquals("a", stored.getSyncId());
        assertEquals(new BigDecimal("10.0000"), stored.getAmount());
        assertEquals(T1, stored.getUpdatedAt());
        assertEquals(CREATED, stored.getCreatedAt());
        assertFalse(stored.isDeleted());
    }

    @Test
    void lastWriteWinsOnUpdatedAt() {
        sync(entry("a", "10", T1, false));

        // Older edit: ignored.
        assertEquals(0, sync(entry("a", "99", CREATED, false)).applied());
        assertEquals(new BigDecimal("10.0000"), repository.findAll().get(0).getAmount());

        // Equal timestamp: the server copy is kept.
        assertEquals(0, sync(entry("a", "98", T1, false)).applied());
        assertEquals(new BigDecimal("10.0000"), repository.findAll().get(0).getAmount());

        // Newer edit: replaces the values but keeps the stored createdAt.
        assertEquals(1, sync(entry("a", "20", T2, false)).applied());
        Entry stored = repository.findAll().get(0);
        assertEquals(new BigDecimal("20.0000"), stored.getAmount());
        assertEquals(T2, stored.getUpdatedAt());
        assertEquals(CREATED, stored.getCreatedAt());
    }

    @Test
    void tombstonesHideEntriesAndANewerEditResurrectsThem() {
        sync(entry("a", "10", T1, false));

        SyncResponse deleted = sync(entry("a", "10", T2, true));
        assertTrue(repository.findAll().get(0).isDeleted());
        assertTrue(deleted.entries().get(0).deleted());
        assertEquals(0, entryService.list(null, null, null, 100).size(),
                "tombstones are hidden from the entries API");
        assertEquals(new BigDecimal("0.00"), entryService.summary().net());

        // An edit newer than the tombstone wins, like any last-write-wins field.
        sync(entry("a", "15", Instant.parse("2025-01-04T10:00:00Z"), false));
        assertFalse(repository.findAll().get(0).isDeleted());
        assertEquals(1, entryService.list(null, null, null, 100).size());
    }

    @Test
    void overwriteModeReplacesTheServerDataset() {
        sync(entry("a", "10", T1, false), entry("b", "20", T1, false));

        SyncResponse response = service.sync(new SyncRequest(List.of(entry("c", "30", T1, false)), "overwrite"));

        assertEquals(1, response.entries().size());
        assertEquals(1, repository.count());
        assertEquals("c", repository.findAll().get(0).getSyncId());
    }

    @Test
    void storesAmountsAndRatesVerbatimWithoutReconversion() {
        service.sync(new SyncRequest(List.of(new SyncEntry("usd-entry",
                LocalDate.of(2025, 2, 1), EntryType.INCOME, null, new BigDecimal("100"),
                "usd", new BigDecimal("1.5"), new BigDecimal("66.6667"), null, CREATED, T1, false)), null));

        Entry stored = repository.findAll().get(0);
        assertEquals("USD", stored.getCurrency());
        assertEquals(new BigDecimal("1.50000000"), stored.getExchangeRate());
        assertEquals(new BigDecimal("66.6667"), stored.getAmountEur(),
                "the historical EUR value is preserved, not recalculated");
    }

    @Test
    void skipsInvalidEntriesButAppliesTheRest() {
        SyncEntry valid = entry("ok", "10", T1, false);
        SyncEntry badAmount = new SyncEntry("x1", LocalDate.of(2025, 1, 1), EntryType.INCOME, null,
                BigDecimal.ZERO, "EUR", BigDecimal.ONE, BigDecimal.ONE, null, CREATED, T1, false);
        SyncEntry badCurrency = new SyncEntry("x2", LocalDate.of(2025, 1, 1), EntryType.INCOME, null,
                BigDecimal.TEN, "EURO", BigDecimal.ONE, BigDecimal.TEN, null, CREATED, T1, false);
        SyncEntry missingCategory = new SyncEntry("x3", LocalDate.of(2025, 1, 1), EntryType.EXPENSE, null,
                BigDecimal.TEN, "EUR", BigDecimal.ONE, BigDecimal.TEN, null, CREATED, T1, false);
        SyncEntry missingTimestamps = new SyncEntry("x4", LocalDate.of(2025, 1, 1), EntryType.INCOME, null,
                BigDecimal.TEN, "EUR", BigDecimal.ONE, BigDecimal.TEN, null, null, null, false);
        SyncEntry missingId = new SyncEntry(" ", LocalDate.of(2025, 1, 1), EntryType.INCOME, null,
                BigDecimal.TEN, "EUR", BigDecimal.ONE, BigDecimal.TEN, null, CREATED, T1, false);

        SyncResponse response = sync(valid, badAmount, badCurrency, missingCategory, missingTimestamps, missingId);

        assertEquals(1, response.applied());
        assertEquals(5, response.skipped());
        assertEquals(1, repository.count());
    }
}
