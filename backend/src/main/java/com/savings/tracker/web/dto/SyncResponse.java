package com.savings.tracker.web.dto;

import java.time.Instant;
import java.util.List;

/**
 * Reply of {@code POST /api/sync}: the complete server dataset after merging.
 *
 * @param entries    every server entry, tombstones included
 * @param serverTime server clock at the moment of the reply
 * @param applied    number of incoming entries inserted or updated
 * @param skipped    number of incoming entries rejected as invalid
 */
public record SyncResponse(List<SyncEntry> entries, Instant serverTime, int applied, int skipped) {
}
