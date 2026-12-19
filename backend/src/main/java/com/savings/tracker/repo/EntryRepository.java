package com.savings.tracker.repo;

import com.savings.tracker.domain.Entry;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

/**
 * Spring Data repository for {@link Entry} records.
 *
 * <p>Filtering, ordering and aggregation are pushed down to the database so
 * that listing and summary calls do not hydrate every row into memory.
 * Entries flagged as deleted are sync tombstones: they stay in the table so
 * deletions propagate between devices, but every query used by the UI or by
 * exports filters them out.
 */
public interface EntryRepository extends JpaRepository<Entry, Long>, JpaSpecificationExecutor<Entry> {

    /**
     * Looks an entry up by its cross-device sync identifier.
     *
     * @param syncId the UUID stored on the entry
     * @return the entry (possibly a tombstone) when it exists
     */
    Optional<Entry> findBySyncId(String syncId);

    /**
     * Returns every live entry ordered from newest to oldest: by date, then by
     * creation time and id as tie-breakers so the ordering is deterministic.
     *
     * @return all non-deleted entries, newest first
     */
    List<Entry> findByDeletedFalseOrderByDateDescCreatedAtDescIdDesc();

    /**
     * Returns every live entry (no particular order) for the cashflow export,
     * which buckets rows by month in memory.
     *
     * @return all non-deleted entries
     */
    List<Entry> findByDeletedFalse();

    /**
     * Groups all live entries by type and category and sums their EUR value
     * inside the database. At most five rows are returned (one income group
     * plus up to four expense categories), which is everything
     * {@code EntryService.summary()} needs.
     *
     * @return aggregated EUR totals per (type, category) pair; {@code category}
     *         is {@code null} for income groups
     */
    @Query("""
            select new com.savings.tracker.repo.GroupTotal(e.type, e.category, sum(e.amountEur))
            from Entry e
            where e.deleted = false
            group by e.type, e.category
            """)
    List<GroupTotal> sumByTypeAndCategory();
}
