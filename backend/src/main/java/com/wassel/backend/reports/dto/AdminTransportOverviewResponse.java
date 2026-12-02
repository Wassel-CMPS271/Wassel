package com.wassel.backend.reports.dto;

import com.wassel.backend.runs.dto.DayType;

import java.time.LocalDate;
import java.util.List;

/**
 * One day for the school's admin (docs/contracts/admin-transport-overview.md). {@code figures} is the transport totals
 * row of the day, not the sum of {@code runs}; {@code studentsOnRoutes} is the roster now.
 */
public record AdminTransportOverviewResponse(LocalDate date, DayType dayType, long studentsOnRoutes, Totals figures,
		List<OverviewRunResponse> runs) {
}
