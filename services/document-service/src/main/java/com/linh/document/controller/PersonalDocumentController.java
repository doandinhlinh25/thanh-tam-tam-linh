package com.linh.document.controller;

import static com.linh.document.services.business.DocumentOperationsService.error;
import com.linh.document.dto.response.ApiResponse;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway;
import com.linh.document.services.authorization.PersonalDocumentAuthorizationGateway.Actor;
import com.linh.document.services.business.PersonalDocumentService;
import com.linh.document.services.business.PersonalDocumentFormat;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;

@RestController
@ConditionalOnProperty(name = "document.personal.enabled", havingValue = "true")
public class PersonalDocumentController {
    private final PersonalDocumentService library;
    private final PersonalDocumentAuthorizationGateway authorization;
    public PersonalDocumentController(PersonalDocumentService library, PersonalDocumentAuthorizationGateway authorization) {
        this.library = library; this.authorization = authorization;
    }
    private Actor actor(HttpServletRequest request, Set<String> query) {
        library.requireEnabled();
        if (!query.containsAll(request.getParameterMap().keySet()) || request.getParameterMap().values().stream().anyMatch(v -> v.length != 1))
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Trường yêu cầu không hợp lệ");
        if (!(request.getAttribute("personalActor") instanceof Actor actor)) throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Vui lòng đăng nhập");
        return actor;
    }
    private void recheck(HttpServletRequest request, Actor actor) {
        if (!actor.equals(authorization.authorize(request, null))) throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Danh tính đã thay đổi");
    }
    @PostMapping(path = "/api/v1/personal-documents", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> upload(HttpServletRequest request,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestParam(value = "file", required = false) MultipartFile file, @RequestParam(required = false) String courseId) {
        var actor = actor(request, Set.of("courseId"));
        if (!(request instanceof MultipartHttpServletRequest multipart) || multipart.getMultiFileMap().size() != 1
                || multipart.getFiles("file").size() != 1 || file == null || file.isEmpty())
            throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Chỉ nhận một tệp PDF hoặc DOCX");
        if (file.getSize() > library.maxBytes()) throw error(HttpStatus.PAYLOAD_TOO_LARGE, "DOCUMENT_FILE_TOO_LARGE", "Tệp vượt giới hạn thư viện cá nhân");
        if (courseId != null && !actor.equals(authorization.authorize(request, courseId)))
            throw error(HttpStatus.UNAUTHORIZED, "SESSION_INVALID", "Danh tính đã thay đổi");
        byte[] bytes;
        try { bytes = file.getBytes(); } catch (java.io.IOException e) { throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Không đọc được tệp"); }
        if (file.getOriginalFilename() == null || !PersonalDocumentFormat.detect(file.getOriginalFilename(), bytes).mediaType.equals(file.getContentType()))
            throw error(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "DOCUMENT_FILE_INVALID", "Loại tệp không khớp nội dung");
        return json(HttpStatus.ACCEPTED, library.upload(actor, key, file.getOriginalFilename(), courseId, bytes));
    }
    @GetMapping("/api/v1/personal-documents")
    public ResponseEntity<?> list(HttpServletRequest request, @RequestParam(defaultValue = "") String q,
            @RequestParam(required = false) String courseId, @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int pageSize) {
        var actor = actor(request, Set.of("q", "courseId", "status", "page", "pageSize"));
        var data = library.list(actor, q, courseId, status, page, pageSize); recheck(request, actor); return json(HttpStatus.OK, data);
    }
    @GetMapping("/api/v1/personal-documents/{id}")
    public ResponseEntity<?> detail(@PathVariable String id, HttpServletRequest request) {
        var actor = actor(request, Set.of());
        var data = PersonalDocumentService.metadata(library.find(actor, id, false)); recheck(request, actor);
        library.find(actor, id, false); return json(HttpStatus.OK, data);
    }
    @GetMapping("/api/v1/personal-documents/{id}/processing")
    public ResponseEntity<?> processing(@PathVariable String id, HttpServletRequest request) {
        var actor = actor(request, Set.of()); var data = library.processing(actor, id);
        recheck(request, actor); library.find(actor, id, false); return json(HttpStatus.OK, data);
    }
    @GetMapping("/api/v1/personal-documents/{id}/content")
    public ResponseEntity<byte[]> content(@PathVariable String id, HttpServletRequest request) {
        var actor = actor(request, Set.of()); var row = library.find(actor, id, false); byte[] bytes = library.content(actor, id);
        recheck(request, actor); library.find(actor, id, false);
        boolean pdf = "PDF".equals(row.getString("format"));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(row.getString("contentType")))
                .header("Content-Disposition", ContentDisposition.builder(pdf ? "inline" : "attachment").filename(row.getString("fileName"), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "sandbox; default-src 'none'").body(bytes);
    }
    @DeleteMapping("/api/v1/personal-documents/{id}")
    public ResponseEntity<?> delete(@PathVariable String id, HttpServletRequest request, @RequestBody(required = false) Map<String, Object> body) {
        var actor = actor(request, Set.of());
        if (body != null && !body.isEmpty()) throw error(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "Body phải rỗng");
        var data = library.delete(actor, id); return json(Boolean.TRUE.equals(data.get("cleanupPending")) ? HttpStatus.ACCEPTED : HttpStatus.OK, data);
    }
    @GetMapping("/api/v1/personal-documents/{id}/deletion")
    public ResponseEntity<?> deletion(@PathVariable String id, HttpServletRequest request) {
        var actor = actor(request, Set.of()); var data = library.deletion(actor, id); recheck(request, actor); return json(HttpStatus.OK, data);
    }
    private ResponseEntity<?> json(HttpStatus status, Object data) { return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(ApiResponse.success(data)); }
}
