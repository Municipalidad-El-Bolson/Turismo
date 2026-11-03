import unittest
from datetime import date, timedelta
from app.participation import daily_participation, program_participation, validate_activity_dates, archived_leave_before_update


class DailyParticipationTests(unittest.TestCase):
    def test_sixty_of_sixty_with_leave(self):
        e = dict(registration_date="2026-01-01", temporary_leave_start="2026-03-02", temporary_leave_end="2026-12-31")
        responses = [date(2026, 1, 1) + timedelta(days=i) for i in range(60)]
        self.assertEqual(daily_participation(e, responses, date(2026, 12, 31)),
                         dict(active_days=60, responded_days=60, participation_percent=100))

    def test_six_of_ten_vs_six_of_hundred(self):
        e = dict(registration_date="2026-01-01")
        responses = [date(2026, 1, 1) + timedelta(days=i) for i in range(6)]
        self.assertEqual(daily_participation(e, responses, date(2026, 1, 10))["participation_percent"], 60)
        self.assertEqual(daily_participation(e, responses, date(2026, 4, 10))["participation_percent"], 6)

    def test_duplicates_count_once(self):
        self.assertEqual(daily_participation(dict(registration_date="2026-01-01"), ["2026-01-01"]*3, date(2026, 1, 1))["responded_days"], 1)

    def test_implicit_registration_full_period(self):
        result = daily_participation({}, ["2026-01-04"], date(2026, 1, 10), date(2026, 1, 1))
        self.assertEqual(result, dict(active_days=10, responded_days=1, participation_percent=10))

    def test_implicit_registration_no_responses(self):
        self.assertEqual(daily_participation({}, [], date(2026, 1, 10), date(2026, 1, 1))["participation_percent"], 0)

    def test_historical_leave_recalculates_implicit_registration(self):
        e = dict(temporary_leave_start="2026-01-02", temporary_leave_end="2026-01-03")
        self.assertEqual(daily_participation(e, ["2026-01-01", "2026-01-02"], date(2026, 1, 4), date(2026, 1, 1)), dict(active_days=2, responded_days=1, participation_percent=50))

    def test_explicit_registration_overrides_implicit(self):
        e = dict(registration_date="2026-01-04")
        self.assertEqual(daily_participation(e, [], date(2026, 1, 10), date(2026, 1, 1))["active_days"], 7)

    def test_no_history_is_unknown(self):
        self.assertIsNone(daily_participation({}, [], date(2026, 1, 1))["participation_percent"])

    def test_leave_dates_inclusive(self):
        e = dict(registration_date="2026-01-01", temporary_leave_start="2026-01-02", temporary_leave_end="2026-01-03")
        self.assertEqual(daily_participation(e, ["2026-01-02", "2026-01-04"], date(2026, 1, 4)), dict(active_days=2, responded_days=1, participation_percent=50))

    def test_closure_and_future_excluded(self):
        e = dict(registration_date="2026-01-02", commercial_closure_date="2026-01-04")
        r = daily_participation(e, ["2026-01-01", "2026-01-02", "2026-01-04", "2027-01-01"], date(2026, 1, 8))
        self.assertEqual(r, dict(active_days=2, responded_days=1, participation_percent=50))

    def test_open_ended_leave(self):
        e = dict(registration_date="2026-01-01", temporary_leave_start="2026-01-02")
        self.assertEqual(daily_participation(e, ["2026-01-01"], date(2026, 4, 1))["participation_percent"], 100)

    def test_no_active_days_not_false_hundred(self):
        e = dict(registration_date="2026-01-02")
        self.assertIsNone(daily_participation(e, [], date(2026, 1, 1))["participation_percent"])

    def test_period_filter(self):
        e = dict(registration_date="2026-01-01")
        self.assertEqual(daily_participation(e, ["2026-01-01", "2026-01-02"], date(2026, 1, 10), date(2026, 1, 2), date(2026, 1, 2))["participation_percent"], 100)

    def test_multiple_historical_leaves(self):
        e = dict(temporary_leave_history=[dict(start="2026-01-02", end="2026-01-03"), dict(start="2026-01-06", end="2026-01-07")])
        self.assertEqual(daily_participation(e, [], date(2026, 1, 10), date(2026, 1, 1))["active_days"], 6)

    def test_overlaps_and_legacy_count_once(self):
        e = dict(temporary_leave_start="2026-01-03", temporary_leave_end="2026-01-05", temporary_leave_history=[dict(start="2026-01-02", end="2026-01-04")] * 2)
        self.assertEqual(daily_participation(e, ["2026-01-03", "2026-01-06"], date(2026, 1, 6), date(2026, 1, 1)), dict(active_days=2, responded_days=1, participation_percent=50))

    def test_historical_leave_dates_rejected(self):
        for period in [dict(start="2026-02-02", end="2026-02-01"), dict(start="2026-01-01")]:
            with self.assertRaises(ValueError):
                validate_activity_dates(dict(temporary_leave_history=[period]))

    def test_replaced_closed_leave_is_archived(self):
        old = dict(temporary_leave_start="2026-01-02", temporary_leave_end="2026-01-03")
        self.assertEqual(archived_leave_before_update(old, dict(temporary_leave_start="2026-02-01")), [dict(start=date(2026, 1, 2), end=date(2026, 1, 3))])
        self.assertEqual(archived_leave_before_update(old, old), [])

    def test_open_leave_cannot_be_discarded(self):
        with self.assertRaises(ValueError):
            archived_leave_before_update(dict(temporary_leave_start="2026-01-01"), {})

    def test_program_counts_only_november_onward(self):
        r = program_participation({}, ["2026-10-31", "2026-11-01", "2026-11-03"], date(2026, 11, 2))
        self.assertEqual(r, dict(active_days=2, responded_days=1, participation_percent=50))

    def test_program_no_responses_is_zero_since_november(self):
        self.assertEqual(program_participation({}, [], date(2026, 11, 2)), dict(active_days=2, responded_days=0, participation_percent=0))

    def test_program_old_leaves_do_not_reduce_november(self):
        e = dict(temporary_leave_history=[dict(start="2026-03-01", end="2026-10-31"), dict(start="2026-01-01", end="2026-02-28")])
        self.assertEqual(program_participation(e, [], date(2026, 11, 2))["active_days"], 2)
        self.assertEqual(e["temporary_leave_history"][1]["start"], "2026-01-01")

    def test_program_leave_crossing_november(self):
        e = dict(temporary_leave_history=[dict(start="2026-10-20", end="2026-11-02")])
        self.assertEqual(program_participation(e, ["2026-11-01", "2026-11-03"], date(2026, 11, 4)), dict(active_days=2, responded_days=1, participation_percent=50))

    def test_program_open_leave_from_march(self):
        e = dict(temporary_leave_start="2026-03-01")
        self.assertIsNone(program_participation(e, [], date(2026, 11, 2))["participation_percent"])

    def test_program_before_launch_has_no_percentage(self):
        self.assertEqual(program_participation({}, [], date(2026, 10, 31))["active_days"], 0)
        self.assertIsNone(program_participation({}, [], date(2026, 11, 2), date(2026, 10, 1), date(2026, 10, 31))["participation_percent"])

    def test_program_later_registration_and_period(self):
        e = dict(registration_date="2026-11-02")
        self.assertEqual(program_participation(e, [], date(2026, 11, 4))["active_days"], 3)
        self.assertEqual(program_participation(e, [], date(2026, 12, 2), date(2026, 12, 1))["active_days"], 2)

    def test_invalid_dates_rejected(self):
        for e in [dict(temporary_leave_end="2026-01-01"), dict(temporary_leave_start="2026-02-01", temporary_leave_end="2026-01-01"), dict(registration_date="2026-02-01", commercial_closure_date="2026-01-01")]:
            with self.assertRaises(ValueError):
                validate_activity_dates(e)


if __name__ == "__main__":
    unittest.main()
