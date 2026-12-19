package com.savings.tracker.web.dto;

import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * Payload for creating or updating an entry.
 *
 * @param date     day the entry belongs to; defaults to today when omitted
 * @param type     whether the entry is income or an expense
 * @param category required for expenses, ignored for income
 * @param amount   positive amount in the given {@code currency}
 * @param currency ISO-4217 currency code; defaults to EUR when missing
 * @param note     optional free-text remark
 */
public record EntryRequest(
        LocalDate date,
        @NotNull EntryType type,
        ExpenseCategory category,
        @NotNull @DecimalMin("0.01") BigDecimal amount,
        String currency,
        String note
) {
}
