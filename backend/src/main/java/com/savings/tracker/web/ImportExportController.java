package com.savings.tracker.web;

import com.savings.tracker.service.ImportExportService;
import com.savings.tracker.web.dto.ImportResult;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;

/**
 * Endpoints for importing spreadsheet data and exporting it again.
 *
 * <p>Two layouts are supported:
 * <ul>
 *   <li>{@code entries}: one row per entry (CSV or XLSX)</li>
 *   <li>{@code cashflow}: the monthly table of the original cashflow.xlsx (XLSX)</li>
 * </ul>
 */
@RestController
public class ImportExportController {

    private static final String XLSX_CONTENT_TYPE =
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private final ImportExportService service;

    public ImportExportController(ImportExportService service) {
        this.service = service;
    }

    /**
     * Imports a CSV or XLSX file as a multipart upload.
     *
     * @param file      uploaded file ({@code .csv}, {@code .xlsx} or {@code .xls})
     * @param layout    {@code auto} (default), {@code cashflow} or {@code entries}
     * @param startYear year assigned to the first month row of a cashflow import
     *                  (optional, defaults to the current year)
     * @return counts and a message describing the import
     * @throws IOException if the uploaded file cannot be read
     */
    @PostMapping(value = "/api/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ImportResult importFile(
            @RequestPart("file") MultipartFile file,
            @RequestParam(defaultValue = "auto") String layout,
            @RequestParam(required = false) Integer startYear) throws IOException {
        return service.importFile(file, layout, startYear);
    }

    /**
     * Downloads the current data as a file attachment.
     *
     * @param layout {@code entries} (default) or {@code cashflow}
     * @param format file format for the entries layout: {@code csv} (default) or {@code xlsx}
     *               (ignored for the cashflow layout, which is always XLSX)
     * @return the generated file with a {@code Content-Disposition} header
     * @throws IOException if the workbook cannot be written
     */
    @GetMapping("/api/export")
    public ResponseEntity<byte[]> export(
            @RequestParam(defaultValue = "entries") String layout,
            @RequestParam(defaultValue = "csv") String format) throws IOException {
        if ("cashflow".equalsIgnoreCase(layout)) {
            return download(service.exportCashflow(), "cashflow-export.xlsx", XLSX_CONTENT_TYPE);
        }
        if ("xlsx".equalsIgnoreCase(format)) {
            return download(service.exportEntriesXlsx(), "entries-export.xlsx", XLSX_CONTENT_TYPE);
        }
        return download(service.exportEntriesCsv(), "entries-export.csv", "text/csv");
    }

    private ResponseEntity<byte[]> download(byte[] body, String filename, String contentType) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(MediaType.parseMediaType(contentType))
                .body(body);
    }
}
