package com.savings.tracker.service;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.domain.EntryType;
import com.savings.tracker.domain.ExpenseCategory;
import com.savings.tracker.repo.EntryRepository;
import com.savings.tracker.web.dto.ImportResult;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.Month;
import java.time.YearMonth;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Imports and exports the two supported table layouts.
 *
 * <ul>
 *   <li><b>entries</b> — one row per entry, CSV or XLSX, with the columns
 *       {@code date, type, category, amount, currency, rate, amount_eur, note}.
 *       Dates are ISO {@code yyyy-MM-dd}; type is {@code INCOME} or
 *       {@code EXPENSE}; category is required for expenses. The rate and
 *       amount_eur columns are optional and recomputed when missing.</li>
 *   <li><b>cashflow</b> — the monthly layout of the original cashflow.xlsx
 *       with columns {@code Month, Dad / Savings, Other / Income, Rent,
 *       Groceries, Transport, Others, Net Saved / Lost}. Each non-zero cell
 *       becomes one aggregated EUR entry dated on the first of the month.
 *       Month rows carry no year, which is supplied as the starting year;
 *       whenever the month number wraps backwards (e.g. December followed by
 *       January) the year advances automatically.</li>
 * </ul>
 */
@Service
public class ImportExportService {

    private static final String[] ENTRY_HEADER = {
            "date", "type", "category", "amount", "currency", "rate", "amount_eur", "note"
    };
    private static final String[] CASHFLOW_HEADER = {
            "Month", "Dad / Savings", "Other / Income", "Rent", "Groceries", "Transport", "Others", "Net Saved / Lost"
    };
    private static final String XLSX_CONTENT_TYPE =
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final Pattern NON_DIGITS = Pattern.compile("[^0-9]");
    /**
     * Every accepted month label prefix (at least three letters, case-insensitive),
     * e.g. {@code JAN}, {@code January} and {@code Sept}, mapped to its month.
     * Precomputed so parsing a row is a single hash lookup instead of scanning
     * all twelve enum constants.
     */
    private static final Map<String, Month> MONTH_LOOKUP = buildMonthLookup();

    private static Map<String, Month> buildMonthLookup() {
        Map<String, Month> lookup = new HashMap<>();
        for (Month month : Month.values()) {
            String name = month.name();
            for (int length = 3; length <= name.length(); length++) {
                lookup.put(name.substring(0, length), month);
            }
        }
        return Map.copyOf(lookup);
    }

    private final EntryRepository repository;
    private final EntryService entryService;
    private final CurrencyService currencyService;

    public ImportExportService(EntryRepository repository, EntryService entryService,
                               CurrencyService currencyService) {
        this.repository = repository;
        this.entryService = entryService;
        this.currencyService = currencyService;
    }

    // ------------------------------------------------------------------ import

    /**
     * Imports an uploaded spreadsheet. CSV files are always treated as the
     * entries layout; XLSX/XLS files use {@code layout} to decide and fall back
     * to sniffing the header row when {@code layout} is {@code auto}.
     *
     * @param file      uploaded CSV or Excel file
     * @param layout    {@code auto}, {@code entries} or {@code cashflow}
     * @param startYear year of the first row for cashflow imports (defaults to the current year)
     * @return counts of imported and skipped rows
     * @throws IOException if the workbook cannot be opened
     */
    @Transactional
    public ImportResult importFile(MultipartFile file, String layout, Integer startYear) throws IOException {
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("").toLowerCase(Locale.ROOT);
        if (name.endsWith(".csv")) {
            return importEntriesCsv(file);
        }
        if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
            try (Workbook workbook = WorkbookFactory.create(file.getInputStream())) {
                Sheet sheet = workbook.getSheetAt(0);
                boolean cashflow = "cashflow".equalsIgnoreCase(layout)
                        || ("auto".equalsIgnoreCase(layout) && isCashflowSheet(sheet));
                return cashflow ? importCashflow(sheet, startYear) : importEntriesXlsx(sheet);
            }
        }
        throw new IllegalArgumentException("Unsupported file type. Use .csv or .xlsx");
    }

    /** A cashflow sheet is recognised by its first header cell reading "Month". */
    private boolean isCashflowSheet(Sheet sheet) {
        Row first = sheet.getRow(0);
        if (first == null) {
            return false;
        }
        String a1 = cellString(first.getCell(0));
        return a1 != null && a1.toLowerCase(Locale.ROOT).contains("month");
    }

    /**
     * Parses comma-separated entries, stripping an optional UTF-8 BOM and using
     * the first row as an optional header.
     */
    private ImportResult importEntriesCsv(MultipartFile file) throws IOException {
        String text = new String(file.getBytes(), StandardCharsets.UTF_8);
        if (text.startsWith("\uFEFF")) {
            text = text.substring(1);
        }
        List<List<String>> rows = new ArrayList<>();
        for (String line : text.split("\\r?\\n")) {
            if (!line.isBlank()) {
                rows.add(parseCsvLine(line));
            }
        }
        return saveEntryRows(rows, "entries-csv");
    }

    /** Reads the first eight columns of the first sheet row by row. */
    private ImportResult importEntriesXlsx(Sheet sheet) {
        List<List<String>> rows = new ArrayList<>();
        for (int r = 0; r <= sheet.getLastRowNum(); r++) {
            Row row = sheet.getRow(r);
            if (row == null) {
                continue;
            }
            List<String> values = new ArrayList<>();
            for (int c = 0; c < ENTRY_HEADER.length; c++) {
                values.add(cellString(row.getCell(c)));
            }
            if (values.stream().allMatch(String::isBlank)) {
                continue;
            }
            rows.add(values);
        }
        return saveEntryRows(rows, "entries-xlsx");
    }

    /**
     * Persists every valid entries row, skipping (and counting) rows that fail
     * parsing so one bad line does not abort the whole import.
     */
    private ImportResult saveEntryRows(List<List<String>> rows, String layout) {
        int imported = 0;
        int skipped = 0;
        boolean first = true;
        for (List<String> row : rows) {
            if (first && !row.isEmpty() && "date".equalsIgnoreCase(row.get(0).trim())) {
                first = false;
                continue;
            }
            first = false;
            try {
                saveEntryRow(row);
                imported++;
            } catch (RuntimeException ex) {
                skipped++;
            }
        }
        return new ImportResult(layout, imported, skipped,
                "Imported " + imported + " entries" + (skipped > 0 ? ", skipped " + skipped + " invalid rows" : ""));
    }

    /**
     * Converts one entries row into an {@link Entry}; missing exchange rates
     * are resolved through {@link CurrencyService}.
     *
     * @throws RuntimeException if the row is malformed
     */
    private void saveEntryRow(List<String> row) {
        if (row.size() < 4) {
            throw new IllegalArgumentException("Not enough columns");
        }
        LocalDate date = LocalDate.parse(row.get(0).trim());
        EntryType type = EntryType.valueOf(row.get(1).trim().toUpperCase(Locale.ROOT));
        String categoryRaw = value(row, 2);
        ExpenseCategory category = categoryRaw == null || categoryRaw.isBlank()
                ? null : ExpenseCategory.valueOf(categoryRaw.trim().toUpperCase(Locale.ROOT));
        BigDecimal amount = new BigDecimal(value(row, 3).replace(",", "."));
        if (amount.signum() <= 0) {
            throw new IllegalArgumentException("Amount must be positive");
        }
        if (type == EntryType.EXPENSE && category == null) {
            throw new IllegalArgumentException("Expense without category");
        }
        String currency = entryService.normalizeCurrency(value(row, 4));
        BigDecimal rate = parseDecimal(value(row, 5));
        BigDecimal amountEur = parseDecimal(value(row, 6));
        String note = value(row, 7);

        BigDecimal effectiveRate = rate != null ? rate : currencyService.rateFor(currency);

        Entry entry = new Entry();
        entry.setDate(date);
        entry.setType(type);
        entry.setCategory(type == EntryType.EXPENSE ? category : null);
        entry.setAmount(amount.setScale(4, RoundingMode.HALF_UP));
        entry.setCurrency(currency);
        entry.setExchangeRate(effectiveRate);
        entry.setAmountEur(amountEur != null
                ? amountEur.setScale(4, RoundingMode.HALF_UP)
                : currencyService.toEur(amount, effectiveRate));
        entry.setNote(note);
        repository.save(entry);
    }

    /**
     * Converts a monthly cashflow sheet into aggregated entries. Rows whose
     * first cell is not a month name (summary block, blank rows) are ignored.
     * Years start at {@code startYear} and advance whenever the month number
     * decreases (e.g. December followed by January).
     */
    private ImportResult importCashflow(Sheet sheet, Integer startYear) {
        int imported = 0;
        int year = startYear != null ? startYear : LocalDate.now().getYear();
        Month lastMonth = null;

        for (int r = 1; r <= sheet.getLastRowNum(); r++) {
            Row row = sheet.getRow(r);
            if (row == null) {
                continue;
            }
            ParsedMonth parsed = parseMonth(cellString(row.getCell(0)));
            if (parsed == null) {
                continue;
            }
            if (parsed.year() != null) {
                year = parsed.year();
            } else if (lastMonth != null && parsed.month().getValue() < lastMonth.getValue()) {
                year++;
            }
            lastMonth = parsed.month();
            LocalDate date = LocalDate.of(year, parsed.month(), 1);

            imported += saveCashflowCell(date, EntryType.INCOME, null, row.getCell(1), "Dad / Savings");
            imported += saveCashflowCell(date, EntryType.INCOME, null, row.getCell(2), "Other / Income");
            imported += saveCashflowCell(date, EntryType.EXPENSE, ExpenseCategory.RENT, row.getCell(3), null);
            imported += saveCashflowCell(date, EntryType.EXPENSE, ExpenseCategory.GROCERIES, row.getCell(4), null);
            imported += saveCashflowCell(date, EntryType.EXPENSE, ExpenseCategory.TRANSPORT, row.getCell(5), null);
            imported += saveCashflowCell(date, EntryType.EXPENSE, ExpenseCategory.OTHER, row.getCell(6), null);
        }

        return new ImportResult("cashflow", imported, 0,
                "Imported " + imported + " entries from the cashflow table");
    }

    /**
     * Creates one entry for a non-zero cashflow cell.
     *
     * @param note optional note for income cells (e.g. "Dad / Savings")
     * @return 1 if an entry was created, 0 for empty or zero cells
     */
    private int saveCashflowCell(LocalDate date, EntryType type, ExpenseCategory category, Cell cell, String note) {
        BigDecimal value = numeric(cell);
        if (value == null || value.signum() == 0) {
            return 0;
        }
        Entry entry = new Entry();
        entry.setDate(date);
        entry.setType(type);
        entry.setCategory(category);
        entry.setAmount(value.abs().setScale(4, RoundingMode.HALF_UP));
        entry.setCurrency("EUR");
        entry.setExchangeRate(BigDecimal.ONE);
        entry.setAmountEur(value.abs().setScale(4, RoundingMode.HALF_UP));
        entry.setNote(note);
        repository.save(entry);
        return 1;
    }

    // ------------------------------------------------------------------ export

    /**
     * Serialises all entries as UTF-8 CSV with the {@link #ENTRY_HEADER} columns.
     */
    public byte[] exportEntriesCsv() {
        StringBuilder sb = new StringBuilder();
        sb.append(String.join(",", ENTRY_HEADER)).append("\r\n");
        for (Entry e : repository.findByDeletedFalseOrderByDateDescCreatedAtDescIdDesc()) {
            sb.append(csvRow(
                    e.getDate().toString(),
                    e.getType().name(),
                    e.getCategory() == null ? "" : e.getCategory().name(),
                    plain(e.getAmount()),
                    e.getCurrency(),
                    plain(e.getExchangeRate()),
                    plain(e.getAmountEur()),
                    e.getNote() == null ? "" : e.getNote()
            )).append("\r\n");
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    /**
     * Builds an XLSX workbook with one row per entry under the {@code entries} sheet.
     */
    public byte[] exportEntriesXlsx() throws IOException {
        try (Workbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("entries");
            CellStyle headerStyle = headerStyle(workbook);
            Row header = sheet.createRow(0);
            for (int c = 0; c < ENTRY_HEADER.length; c++) {
                Cell cell = header.createCell(c);
                cell.setCellValue(ENTRY_HEADER[c]);
                cell.setCellStyle(headerStyle);
            }
            int r = 1;
            for (Entry e : repository.findByDeletedFalseOrderByDateDescCreatedAtDescIdDesc()) {
                Row row = sheet.createRow(r++);
                row.createCell(0).setCellValue(e.getDate().toString());
                row.createCell(1).setCellValue(e.getType().name());
                row.createCell(2).setCellValue(e.getCategory() == null ? "" : e.getCategory().name());
                row.createCell(3).setCellValue(e.getAmount().doubleValue());
                row.createCell(4).setCellValue(e.getCurrency());
                row.createCell(5).setCellValue(e.getExchangeRate().doubleValue());
                row.createCell(6).setCellValue(e.getAmountEur().doubleValue());
                row.createCell(7).setCellValue(e.getNote() == null ? "" : e.getNote());
            }
            for (int c = 0; c < ENTRY_HEADER.length; c++) {
                sheet.setColumnWidth(c, 16 * 256);
            }
            workbook.write(out);
            return out.toByteArray();
        }
    }

    /**
     * Re-aggregates entries into the original monthly cashflow layout. Entries
     * are grouped by calendar month; income whose note contains "other" goes to
     * the Other / Income column, all other income to Dad / Savings. The sheet
     * also contains the Total Saved / Lost and category totals block in columns J–K.
     */
    public byte[] exportCashflow() throws IOException {
        // Rows are bucketed into a TreeMap keyed by month, so entries need no
        // database ORDER BY and no explicit sort over all entries; only the
        // distinct months are kept in order.
        Map<YearMonth, CashflowRow> months = new TreeMap<>();
        for (Entry e : repository.findByDeletedFalse()) {
            CashflowRow row = months.computeIfAbsent(YearMonth.from(e.getDate()), key -> new CashflowRow());
            BigDecimal value = e.getAmountEur() == null ? BigDecimal.ZERO : e.getAmountEur();
            if (e.getType() == EntryType.INCOME) {
                String note = e.getNote() == null ? "" : e.getNote().toLowerCase(Locale.ROOT);
                if (note.contains("other")) {
                    row.otherIncome = row.otherIncome.add(value);
                } else {
                    row.dadSavings = row.dadSavings.add(value);
                }
            } else if (e.getCategory() != null) {
                switch (e.getCategory()) {
                    case RENT -> row.rent = row.rent.add(value);
                    case GROCERIES -> row.groceries = row.groceries.add(value);
                    case TRANSPORT -> row.transport = row.transport.add(value);
                    case OTHER -> row.other = row.other.add(value);
                }
            }
        }

        try (Workbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("main");
            CellStyle headerStyle = headerStyle(workbook);
            CellStyle moneyStyle = workbook.createCellStyle();
            moneyStyle.setDataFormat(workbook.createDataFormat().getFormat("#,##0.00"));
            CellStyle labelStyle = workbook.createCellStyle();
            Font bold = workbook.createFont();
            bold.setBold(true);
            labelStyle.setFont(bold);

            Row header = sheet.createRow(0);
            for (int c = 0; c < CASHFLOW_HEADER.length; c++) {
                Cell cell = header.createCell(c);
                cell.setCellValue(CASHFLOW_HEADER[c]);
                cell.setCellStyle(headerStyle);
            }

            int r = 1;
            BigDecimal totalNet = BigDecimal.ZERO;
            BigDecimal totalGroceries = BigDecimal.ZERO;
            BigDecimal totalTransport = BigDecimal.ZERO;
            BigDecimal totalOther = BigDecimal.ZERO;

            for (Map.Entry<YearMonth, CashflowRow> month : months.entrySet()) {
                CashflowRow values = month.getValue();
                Row row = sheet.createRow(r++);
                row.createCell(0).setCellValue(
                        month.getKey().getMonth().getDisplayName(TextStyle.FULL, Locale.ENGLISH)
                                + " " + month.getKey().getYear());
                money(row, 1, values.dadSavings, moneyStyle);
                money(row, 2, values.otherIncome, moneyStyle);
                money(row, 3, values.rent, moneyStyle);
                money(row, 4, values.groceries, moneyStyle);
                money(row, 5, values.transport, moneyStyle);
                money(row, 6, values.other, moneyStyle);

                BigDecimal net = values.dadSavings.add(values.otherIncome)
                        .subtract(values.rent).subtract(values.groceries)
                        .subtract(values.transport).subtract(values.other);
                money(row, 7, net, moneyStyle);

                totalNet = totalNet.add(net);
                totalGroceries = totalGroceries.add(values.groceries);
                totalTransport = totalTransport.add(values.transport);
                totalOther = totalOther.add(values.other);
            }

            summary(sheet, 1, "Total Saved / Lost", totalNet, labelStyle, moneyStyle);
            summary(sheet, 3, "Groceries", totalGroceries, labelStyle, moneyStyle);
            summary(sheet, 4, "Transport", totalTransport, labelStyle, moneyStyle);
            summary(sheet, 5, "Others", totalOther, labelStyle, moneyStyle);

            sheet.setColumnWidth(0, 18 * 256);
            for (int c = 1; c <= 7; c++) {
                sheet.setColumnWidth(c, 15 * 256);
            }
            sheet.setColumnWidth(9, 20 * 256);

            workbook.write(out);
            return out.toByteArray();
        }
    }

    private void summary(Sheet sheet, int rowIndex, String label, BigDecimal value,
                         CellStyle labelStyle, CellStyle moneyStyle) {
        Row row = sheet.getRow(rowIndex) != null ? sheet.getRow(rowIndex) : sheet.createRow(rowIndex);
        Cell labelCell = row.createCell(9);
        labelCell.setCellValue(label);
        labelCell.setCellStyle(labelStyle);
        money(row, 10, value, moneyStyle);
    }

    private void money(Row row, int column, BigDecimal value, CellStyle style) {
        Cell cell = row.createCell(column);
        cell.setCellValue(value.doubleValue());
        cell.setCellStyle(style);
    }

    private CellStyle headerStyle(Workbook workbook) {
        CellStyle style = workbook.createCellStyle();
        Font font = workbook.createFont();
        font.setBold(true);
        style.setFont(font);
        style.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
        style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        return style;
    }

    // ------------------------------------------------------------------ helpers

    /** Parsed month name plus an optional four-digit year from labels like "Jan 2025". */
    private record ParsedMonth(Month month, Integer year) {
    }

    private ParsedMonth parseMonth(String label) {
        if (label == null || label.isBlank()) {
            return null;
        }
        String[] parts = label.trim().split("\\s+");
        String word = parts[0];
        Month month = word.length() >= 3
                ? MONTH_LOOKUP.get(word.toUpperCase(Locale.ROOT))
                : null;
        if (month == null) {
            return null;
        }
        Integer year = null;
        if (parts.length > 1) {
            String digits = NON_DIGITS.matcher(parts[1]).replaceAll("");
            if (!digits.isEmpty()) {
                try {
                    int parsed = Integer.parseInt(digits);
                    if (parsed >= 1900 && parsed <= 2200) {
                        year = parsed;
                    }
                } catch (NumberFormatException ignored) {
                    // Too many digits to be a year: treat it as an unlabelled row.
                }
            }
        }
        return new ParsedMonth(month, year);
    }

    private String cellString(Cell cell) {
        if (cell == null) {
            return "";
        }
        CellType type = cell.getCellType() == CellType.FORMULA
                ? cell.getCachedFormulaResultType() : cell.getCellType();
        return switch (type) {
            case NUMERIC -> {
                if (DateUtil.isCellDateFormatted(cell)) {
                    yield cell.getLocalDateTimeCellValue().toLocalDate().toString();
                }
                yield plain(BigDecimal.valueOf(cell.getNumericCellValue()));
            }
            case STRING -> cell.getStringCellValue().trim();
            case BOOLEAN -> String.valueOf(cell.getBooleanCellValue());
            default -> "";
        };
    }

    private BigDecimal numeric(Cell cell) {
        if (cell == null) {
            return null;
        }
        CellType type = cell.getCellType() == CellType.FORMULA
                ? cell.getCachedFormulaResultType() : cell.getCellType();
        try {
            return switch (type) {
                case NUMERIC -> BigDecimal.valueOf(cell.getNumericCellValue());
                case STRING -> {
                    String text = cell.getStringCellValue().trim().replace(",", ".");
                    yield text.isEmpty() ? null : new BigDecimal(text);
                }
                default -> null;
            };
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private BigDecimal parseDecimal(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        return new BigDecimal(raw.trim().replace(",", "."));
    }

    private String value(List<String> row, int index) {
        return index < row.size() ? row.get(index).trim() : "";
    }

    private String plain(BigDecimal value) {
        return value == null ? "" : value.stripTrailingZeros().toPlainString();
    }

    private String csvRow(String... values) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < values.length; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append(csvEscape(values[i]));
        }
        return sb.toString();
    }

    private String csvEscape(String value) {
        if (value == null) {
            return "";
        }
        if (value.contains(",") || value.contains("\"") || value.contains("\n")) {
            return '"' + value.replace("\"", "\"\"") + '"';
        }
        return value;
    }

    private List<String> parseCsvLine(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (quoted) {
                if (ch == '"') {
                    if (i + 1 < line.length() && line.charAt(i + 1) == '"') {
                        current.append('"');
                        i++;
                    } else {
                        quoted = false;
                    }
                } else {
                    current.append(ch);
                }
            } else if (ch == '"') {
                quoted = true;
            } else if (ch == ',') {
                out.add(current.toString());
                current.setLength(0);
            } else {
                current.append(ch);
            }
        }
        out.add(current.toString());
        return out;
    }

    private static final class CashflowRow {
        private BigDecimal dadSavings = BigDecimal.ZERO;
        private BigDecimal otherIncome = BigDecimal.ZERO;
        private BigDecimal rent = BigDecimal.ZERO;
        private BigDecimal groceries = BigDecimal.ZERO;
        private BigDecimal transport = BigDecimal.ZERO;
        private BigDecimal other = BigDecimal.ZERO;
    }
}
