package com.savings.tracker.web.dto;

import com.savings.tracker.domain.ExpenseCategory;

import java.math.BigDecimal;
import java.util.Map;

/**
 * Aggregated totals over all entries, in EUR.
 *
 * @param income              sum of all income
 * @param expenses            sum of all expenses
 * @param net                 {@code income - expenses} (positive = saved)
 * @param expensesByCategory  expense totals per category (all categories present, zero-filled)
 */
public record SummaryResponse(
        BigDecimal income,
        BigDecimal expenses,
        BigDecimal net,
        Map<ExpenseCategory, BigDecimal> expensesByCategory
) {
}
