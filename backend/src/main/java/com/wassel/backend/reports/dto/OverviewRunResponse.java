package com.wassel.backend.reports.dto;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.wassel.backend.routes.dto.RouteDriverSummary;
import com.wassel.backend.routes.dto.RouteVehicleSummary;
import com.wassel.backend.runs.dto.RunCountsResponse;
import com.wassel.backend.runs.dto.RunResponse;
import com.wassel.backend.runs.dto.RunRouteResponse;
import com.wassel.backend.runs.entity.RunDirection;
import com.wassel.backend.runs.entity.RunState;

import java.time.Instant;
import java.time.LocalTime;

/** One row of the admin's overview: a run without its id, date or location sharing (the admin acts on no run). */
public record OverviewRunResponse(RunRouteResponse route, RunDirection direction, RunState state,
		@JsonFormat(pattern = "HH:mm") LocalTime schoolTime, Instant startedAt, Instant endedAt,
		RouteVehicleSummary vehicle, RouteDriverSummary driver, RunCountsResponse counts) {

	public static OverviewRunResponse of(RunResponse run) {
		return new OverviewRunResponse(run.route(), run.direction(), run.state(), run.schoolTime(), run.startedAt(),
				run.endedAt(), run.vehicle(), run.driver(), run.counts());
	}
}
