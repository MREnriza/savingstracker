package com.savings.tracker.domain;

/**
 * Fixed set of spending categories, mirroring the columns of the original
 * cashflow spreadsheet: Rent, Groceries, Transport and Others.
 */
public enum ExpenseCategory {
    /** Rent for the property the user lives in. */
    RENT,
    /** Supplies and food bought in shops. */
    GROCERIES,
    /** Fuel, public transport, train / plane tickets, OV-chipkaart. */
    TRANSPORT,
    /** Long-term purchases, leisure, government fees and everything else. */
    OTHER
}
