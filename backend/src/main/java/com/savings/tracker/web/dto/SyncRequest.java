package com.savings.tracker.web.dto;

import java.util.List;

/**
 * Payload of {@code POST /api/sync}.
 *
 * @param entries every entry known to the client, tombstones included
 * @param mode    {@code merge} (default) or {@code overwrite}: overwrite first
 *                discards the server dataset and then stores {@code entries}
 *                verbatim, which is the clean-bootstrap path when the same
 *                data already exists on both sides
 */
public record SyncRequest(List<SyncEntry> entries, String mode) {
}
