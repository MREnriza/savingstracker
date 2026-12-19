package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.web.dto.EntryRequest;
import com.savings.tracker.web.dto.ImportResult;
import com.savings.tracker.web.dto.SummaryResponse;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.TestPropertySource;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * Integration-style tests for the import/export service.
 *
 * <p>Runs against an in-memory H2 database and a mocked {@link CurrencyService}
 * so the tests are deterministic and work offline.
 */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:h2:mem:savings-test;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
class ImportExportServiceTest {

    @Autowired
    private ImportExportService service;

    @Autowired
    private EntryService entryService;

    @Autowired
    private EntryRepository repository;

    @MockBean
    private CurrencyService currencyService;

    @BeforeEach
    void setUp() {
        repository.deleteAll();
        when(currencyService.rateFor(any())).thenReturn(BigDecimal.ONE);
        when(currencyService.toEur(any(), any())).thenAnswer(invocation -> invocation.getArgument(0));
    }

    /** Verifies auto-detection, column mapping, totals and the year roll-over of a cashflow sheet. */
    @Test
    void importsCashflowLayoutRollingYearsOver() throws IOException {
        byte[] workbook = cashflowWorkbook(
                new Object[]{"January", 1000, 100, 500, 50, 20, 30},
                new Object[]{"February", 1000, 0, 500, 60, 10, 0},
                new Object[]{"January", 1000, 0, 500, 0, 0, 0}
        );
        MockMultipartFile file = new MockMultipartFile(
                "file", "cashflow.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", workbook);

        ImportResult result = service.importFile(file, "auto", 2025);

        assertEquals("cashflow", result.layout());
        assertEquals(12, result.imported());
        assertEquals(0, result.skipped());

        SummaryResponse summary = entryService.summary();
        assertEquals(new BigDecimal("1430.00"), summary.net());

        long entriesInSecondCycle = repository.findAll().stream()
                .filter(entry -> entry.getDate().getYear() == 2026)
                .count();
        assertEquals(2, entriesInSecondCycle, "January after February must roll over to 2026");
    }

    /** Exports an entry to CSV, re-imports it and checks the persisted values. */
    @Test
    void entriesCsvRoundTrips() throws IOException {
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 15), EntryType.EXPENSE,
                ExpenseCategory.GROCERIES, new BigDecimal("12.50"), "EUR", "lunch"));
        byte[] csv = service.exportEntriesCsv();
        repository.deleteAll();

        MockMultipartFile file = new MockMultipartFile("file", "entries.csv", "text/csv", csv);
        ImportResult result = service.importFile(file, "auto", null);

        assertEquals(1, result.imported());
        assertEquals(1, repository.count());
        Entry entry = repository.findAll().get(0);
        assertEquals(ExpenseCategory.GROCERIES, entry.getCategory());
        assertEquals(0, new BigDecimal("12.50").compareTo(entry.getAmountEur()));
    }

    /** Checks that entries are aggregated into the right monthly columns with a correct net. */
    @Test
    void cashflowExportAggregatesMonthlyColumns() throws Exception {
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 3), EntryType.INCOME,
                null, new BigDecimal("100"), "EUR", "Dad / Savings"));
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 10), EntryType.INCOME,
                null, new BigDecimal("50"), "EUR", "Other / Income"));
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 12), EntryType.EXPENSE,
                ExpenseCategory.RENT, new BigDecimal("30"), "EUR", null));
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 20), EntryType.EXPENSE,
                ExpenseCategory.GROCERIES, new BigDecimal("20"), "EUR", null));

        byte[] xlsx = service.exportCashflow();

        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(xlsx))) {
            Sheet sheet = workbook.getSheetAt(0);
            Row row = sheet.getRow(1);
            assertEquals("January 2025", row.getCell(0).getStringCellValue());
            assertEquals(100.0, row.getCell(1).getNumericCellValue());
            assertEquals(50.0, row.getCell(2).getNumericCellValue());
            assertEquals(30.0, row.getCell(3).getNumericCellValue());
            assertEquals(20.0, row.getCell(4).getNumericCellValue());
            assertEquals(100.0, row.getCell(7).getNumericCellValue());
        }
    }

    /** Deleted entries (sync tombstones) must never appear in exports. */
    @Test
    void exportsSkipDeletedEntries() throws IOException {
        entryService.create(new EntryRequest(LocalDate.of(2025, 1, 5), EntryType.INCOME,
                null, new BigDecimal("100"), "EUR", "keep"));
        var removed = entryService.create(new EntryRequest(LocalDate.of(2025, 2, 5), EntryType.INCOME,
                null, new BigDecimal("50"), "EUR", "remove"));
        entryService.delete(removed.id());

        String csv = new String(service.exportEntriesCsv(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals(2, csv.split("\r\n").length, "header plus the one live entry");
        assertEquals(false, csv.contains("remove"));

        byte[] xlsx = service.exportCashflow();
        try (Workbook workbook = WorkbookFactory.create(new ByteArrayInputStream(xlsx))) {
            Sheet sheet = workbook.getSheetAt(0);
            assertEquals("January 2025", sheet.getRow(1).getCell(0).getStringCellValue());
            assertEquals(null, sheet.getRow(2), "the deleted February row is gone");
        }
    }

    private byte[] cashflowWorkbook(Object[]... rows) throws IOException {
        String[] header = {"Month", "Dad / Savings", "Other / Income", "Rent",
                "Groceries", "Transport", "Others", "Net Saved / Lost"};
        try (Workbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("main");
            Row headerRow = sheet.createRow(0);
            for (int c = 0; c < header.length; c++) {
                headerRow.createCell(c).setCellValue(header[c]);
            }
            int r = 1;
            for (Object[] data : rows) {
                Row row = sheet.createRow(r++);
                row.createCell(0).setCellValue((String) data[0]);
                for (int c = 1; c < data.length; c++) {
                    row.createCell(c).setCellValue(((Number) data[c]).doubleValue());
                }
            }
            workbook.write(out);
            return out.toByteArray();
        }
    }
}
