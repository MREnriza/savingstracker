package com.savings.tracker.web.dto;

/**
 * Outcome of an import operation.
 *
 * @param layout   detected or requested layout ({@code entries-csv}, {@code entries-xlsx} or {@code cashflow})
 * @param imported number of entries persisted
 * @param skipped  number of rows ignored because they were invalid
 * @param message  human-readable summary suitable for showing in the UI
 */
public record ImportResult(
        String layout,
        int imported,
        int skipped,
        String message
) {
}
