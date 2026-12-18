// Every privacy decision is made in this file.
//
//   teen   -> only themselves
//   parent -> the students listed on their parent record
//   coach  -> the students listed on their coach record
import { forbidden, notFound } from './errors.js';

/** Turns the authenticated identity into the set of students it may act for. */
export function identify(data, callerId, role) {
  let studentIds;
  if (role === 'teen') {
    studentIds = data.students.filter((s) => s.student_id === callerId).map((s) => s.student_id);
  } else if (role === 'parent') {
    studentIds = data.parents.find((p) => p.parent_id === callerId)?.student_ids;
  } else if (role === 'coach') {
    studentIds = data.coaches.find((c) => c.coach_id === callerId)?.student_ids;
  }
  if (!studentIds?.length) throw forbidden('Unknown caller_id for this role.');
  return { id: callerId, role, studentIds };
}

/** The student record, if this caller may act for that student. */
export function studentFor(data, caller, studentId) {
  const student = data.students.find((s) => s.student_id === studentId);
  if (!student) throw notFound('No student with that id. Use list_students to get valid ids.');
  assertCanActFor(caller, student.student_id);
  return student;
}

export function assertCanActFor(caller, studentId) {
  if (!caller.studentIds.includes(studentId)) {
    throw forbidden('This caller has no access to that student.');
  }
}

/** Internal staff material is for coaches only. */
export function canSeeFaq(caller, faq) {
  return faq.audience === 'all' || caller.role === 'coach';
}
