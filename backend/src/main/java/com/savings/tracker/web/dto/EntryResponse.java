package com.savings.tracker.web.dto;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * Representation of a stored entry returned by the API.
 *
 * @param amount       original amount in {@code currency}
 * @param exchangeRate units of {@code currency} per 1 EUR at recording time
 * @param amountEur    EUR value of the entry (used for all totals and charts)
 */
public record EntryResponse(
        Long id,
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
        Instant updatedAt
) {
    /**
     * Maps a persisted entity to its API representation.
     *
     * @param e the stored entry
     * @return response DTO with all fields copied
     */
    public static EntryResponse from(Entry e) {
        return new EntryResponse(
                e.getId(),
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
                e.getUpdatedAt()
        );
    }
}
