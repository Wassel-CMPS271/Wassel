package com.wassel.backend.reports.controller;

import com.wassel.backend.reports.dto.AdminTransportOverviewResponse;
import com.wassel.backend.reports.service.ReportService;
import com.wassel.backend.users.entity.User;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

/** The admin's one-day transport overview (SCRUM-276). The school is always taken from the authenticated admin. */
@RestController
@RequestMapping("/api/admin/transport-overview")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminTransportOverviewController {

	private final ReportService reportService;

	@GetMapping
	public AdminTransportOverviewResponse overview(@AuthenticationPrincipal User admin,
			@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
		if (admin == null) {
			throw new AccessDeniedException("No authenticated school admin");
		}
		return reportService.overview(admin.getSchoolId(), date);
	}
}
