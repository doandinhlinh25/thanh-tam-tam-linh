package com.linh.document.services.business;

import static com.linh.document.services.business.DocumentOperationsService.error;
import java.io.ByteArrayInputStream;
import java.util.*;
import java.util.zip.ZipInputStream;
import org.springframework.http.HttpStatus;

/** Bounded format checks only; parsing/chunking is a separate worker responsibility. */
public enum PersonalDocumentFormat {
    PDF("application/pdf", ".pdf"), DOCX("application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx");
    public final String mediaType, extension;
    PersonalDocumentFormat(String mediaType, String extension) { this.mediaType = mediaType; this.extension = extension; }
    public static PersonalDocumentFormat detect(String filename, byte[] bytes) {
        String name = filename.toLowerCase(Locale.ROOT);
        if (name.endsWith(".pdf") && bytes.length >= 5 && new String(bytes, 0, 5, java.nio.charset.StandardCharsets.US_ASCII).equals("%PDF-")) return PDF;
        if (name.endsWith(".docx")) {
            Set<String> names = new HashSet<>(); long expanded = 0;
            Map<String, byte[]> xml = new HashMap<>();
            try (var zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
                for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                    String part = entry.getName();
                    if (!names.add(part) || names.size() > 256 || part.startsWith("/") || part.contains("..") || part.contains("\\")
                            || part.toLowerCase(Locale.ROOT).contains("vbaproject")) throw new IllegalArgumentException();
                    byte[] buffer = new byte[8192];
                    var partBytes = new java.io.ByteArrayOutputStream();
                    boolean inspect = Set.of("[Content_Types].xml", "word/document.xml", "_rels/.rels").contains(part);
                    for (int read = zip.read(buffer); read >= 0; read = zip.read(buffer)) {
                        expanded += read;
                        if (expanded > 20L * 1024 * 1024) throw new IllegalArgumentException();
                        if (inspect) partBytes.write(buffer, 0, read);
                    }
                    if (inspect) xml.put(part, partBytes.toByteArray());
                }
                if (xml.containsKey("[Content_Types].xml") && xml.containsKey("word/document.xml") && xml.containsKey("_rels/.rels")) {
                    checkXml(xml.get("[Content_Types].xml"), "Types"); checkXml(xml.get("word/document.xml"), "document");
                    checkXml(xml.get("_rels/.rels"), "Relationships"); return DOCX;
                }
            } catch (Exception invalid) { /* Unknown/encrypted/oversized ZIP is not accepted as DOCX. */ }
        }
        throw error(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "DOCUMENT_FILE_INVALID", "Cần PDF hoặc gói DOCX hợp lệ trong giới hạn");
    }
    private static void checkXml(byte[] xml, String root) throws javax.xml.stream.XMLStreamException {
        var factory = javax.xml.stream.XMLInputFactory.newFactory();
        factory.setProperty(javax.xml.stream.XMLInputFactory.SUPPORT_DTD, false);
        factory.setProperty("javax.xml.stream.isSupportingExternalEntities", false);
        var reader = factory.createXMLStreamReader(new ByteArrayInputStream(xml)); boolean first = true;
        try {
            while (reader.hasNext()) {
                int event = reader.next();
                if (event == javax.xml.stream.XMLStreamConstants.DTD || event == javax.xml.stream.XMLStreamConstants.ENTITY_REFERENCE)
                    throw new javax.xml.stream.XMLStreamException("Entities not allowed");
                if (event == javax.xml.stream.XMLStreamConstants.START_ELEMENT && first) {
                    if (!root.equals(reader.getLocalName())) throw new javax.xml.stream.XMLStreamException("Invalid package XML root");
                    first = false;
                }
            }
            if (first) throw new javax.xml.stream.XMLStreamException("Missing package XML");
        } finally { reader.close(); }
    }
}
