package com.savings.tracker.repo;

import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;

import java.math.BigDecimal;

/**
 * Database projection holding the summed EUR amount of one {@code (type, category)}
 * group returned by {@link EntryRepository#sumByTypeAndCategory()}.
 *
 * @param type     entry type of the group
 * @param category expense category; {@code null} for income groups
 * @param total    sum of {@code amountEur} over all entries in the group
 */
public record GroupTotal(EntryType type, ExpenseCategory category, BigDecimal total) {
}
