package com.savings.tracker.domain;

/**
 * Direction of a cash-flow entry: money coming in or money going out.
 */
public enum EntryType {
    /** Salary, savings contributions or other incoming money. */
    INCOME,
    /** Any outgoing payment, always paired with an {@link ExpenseCategory}. */
    EXPENSE
}
