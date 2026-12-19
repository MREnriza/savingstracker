package com.savings.tracker.web.dto;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * One entry as exchanged by the sync protocol.
 *
 * <p>Carries the cross-device {@code syncId} instead of the local numeric id,
 * the full stored values (including the historical EUR amount and exchange
 * rate, which sync never recalculates) and the {@code deleted} tombstone flag.
 * Timestamps come from the originating device and drive last-write-wins.
 *
 * @param syncId      stable cross-device identifier
 * @param deleted     tombstone flag; {@code null} is treated as {@code false}
 * @param createdAt   creation timestamp on the originating device
 * @param updatedAt   last-edit timestamp on the originating device
 */
public record SyncEntry(
        String syncId,
        LocalDate date,
        EntryType type,
        ExpenseCategory category,
        BigDecimal amount,
        String currency,
        BigDecimal exchangeRate,
        BigDecimal amountEur,
        String note,
        Instant createdAt,
        Instant updatedAt,
        Boolean deleted
) {
    /**
     * Maps a persisted entry (including tombstones) to its sync representation.
     *
     * @param e the stored entry
     * @return wire representation with all fields copied
     */
    public static SyncEntry from(Entry e) {
        return new SyncEntry(
                e.getSyncId(),
                e.getDate(),
                e.getType(),
                e.getCategory(),
                e.getAmount(),
                e.getCurrency(),
                e.getExchangeRate(),
                e.getAmountEur(),
                e.getNote(),
                e.getCreatedAt(),
                e.getUpdatedAt(),
                e.isDeleted()
        );
    }
}
