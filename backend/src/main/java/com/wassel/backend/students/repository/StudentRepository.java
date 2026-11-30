package com.wassel.backend.students.repository;

import com.wassel.backend.students.entity.Student;
import com.wassel.backend.students.entity.StudentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Every query is scoped by school id, so callers can't read or modify across the tenant
 * boundary.
 */
public interface StudentRepository extends JpaRepository<Student, UUID> {

	List<Student> findBySchoolIdOrderByCreatedAtAsc(UUID schoolId);

	Optional<Student> findBySchoolIdAndId(UUID schoolId, UUID id);

	boolean existsBySchoolIdAndFirstNameIgnoreCaseAndLastNameIgnoreCaseAndGuardianPhone(
			UUID schoolId, String firstName, String lastName, String guardianPhone);

	/**
	 * A key that is equal for two names exactly when {@code existsBy...IgnoreCase} above calls them the same, asked of the
	 * database itself ({@code upper(...)}), so an import never disagrees with single create about characters such as
	 * {@code ß} or Turkish {@code İ}. One short query per name, so the import compares keys in memory instead of asking
	 * about every pair. The length prefix keeps ("ab", "c") apart from ("a", "bc").
	 */
	@Query(value = "SELECT char_length(upper(CAST(:first AS text))) || ':' || upper(CAST(:first AS text)) "
			+ "|| upper(CAST(:last AS text))", nativeQuery = true)
	String nameKey(@Param("first") String first, @Param("last") String last);

	long countBySchoolIdAndRouteId(UUID schoolId, UUID routeId);

	/** How many students are on each of these routes (every status, like {@link #countBySchoolIdAndRouteId}). A route with none is missing. */
	@Query("SELECT s.routeId AS routeId, COUNT(s) AS total FROM Student s "
			+ "WHERE s.schoolId = :schoolId AND s.routeId IN :routeIds GROUP BY s.routeId")
	List<RouteCount> countByRoute(@Param("schoolId") UUID schoolId, @Param("routeIds") Collection<UUID> routeIds);

	/** Which students are on these routes, no order, for a caller that only needs the ids per route. */
	@Query("SELECT s.routeId AS routeId, s.id AS studentId FROM Student s "
			+ "WHERE s.schoolId = :schoolId AND s.routeId IN :routeIds")
	List<RouteMember> findMembersOfRoutes(@Param("schoolId") UUID schoolId,
			@Param("routeIds") Collection<UUID> routeIds);

	interface RouteCount {

		UUID getRouteId();

		long getTotal();
	}

	interface RouteMember {

		UUID getRouteId();

		UUID getStudentId();
	}

	long countBySchoolIdAndStatusAndRouteIdIsNotNull(UUID schoolId, StudentStatus status);

	boolean existsBySchoolIdAndIdAndRouteId(UUID schoolId, UUID id, UUID routeId);

	List<Student> findBySchoolIdAndRouteIdOrderByStopPositionAsc(UUID schoolId, UUID routeId);

	List<Student> findBySchoolIdAndParentUserIdOrderByFirstNameAsc(UUID schoolId, UUID parentUserId);

	List<Student> findBySchoolIdAndIdIn(UUID schoolId, Collection<UUID> ids);

	/** Null when the route has no stops yet. The next stop's position is this plus one. */
	@Query("SELECT MAX(s.stopPosition) FROM Student s WHERE s.schoolId = :schoolId AND s.routeId = :routeId")
	Integer findMaxStopPosition(@Param("schoolId") UUID schoolId, @Param("routeId") UUID routeId);

	// Each filter is skipped when its parameter is null; "query" matches firstName, lastName, or
	// guardianName case-insensitively (SCRUM-167).
	// :query is CAST to string everywhere it appears: unlike :status/:grade/:route, which are
	// compared directly against a typed entity attribute and so get their type from there, :query
	// only ever appears inside CONCAT(...)/LOWER(...), which gives Hibernate no typed attribute to
	// infer from. A null :query then goes to PostgreSQL untyped, and the PG JDBC driver guesses
	// bytea, so LOWER(bytea) fails with "function lower(bytea) does not exist" (an in-memory test
	// database didn't care, which is why this only showed up on a real PostgreSQL). The CAST forces
	// the string type regardless of value.
	@Query("""
			SELECT s FROM Student s
			WHERE s.schoolId = :schoolId
			AND (:status IS NULL OR s.status = :status)
			AND (:grade IS NULL OR s.grade = :grade)
			AND (:route IS NULL OR s.route = :route)
			AND (CAST(:query AS string) IS NULL
				OR LOWER(s.firstName) LIKE LOWER(CONCAT('%', CAST(:query AS string), '%'))
				OR LOWER(s.lastName) LIKE LOWER(CONCAT('%', CAST(:query AS string), '%'))
				OR LOWER(s.guardianName) LIKE LOWER(CONCAT('%', CAST(:query AS string), '%')))
			ORDER BY s.createdAt ASC
			""")
	List<Student> search(@Param("schoolId") UUID schoolId, @Param("status") StudentStatus status,
			@Param("grade") String grade, @Param("route") String route, @Param("query") String query);
}
