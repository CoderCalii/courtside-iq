from datetime import UTC, datetime

import numpy as np
import pytest

from backend.score_replay import inputs, replay, simulate


def test_sampling_keeps_paired_errors_and_resolves_tied_finals():
    residuals = np.array([[1, -1, -1, 1, 0, 0, 0, 0], [2, -2, -2, 2, 0, 0, 0, 0]])

    def draw():
        return simulate(
            np.full(8, 25),
            residuals,
            np.array([[12, 9]]),
            np.random.default_rng(1),
            100,
        )

    scores = draw()
    assert np.array_equal(draw(), scores)
    assert scores.shape == (100, 5, 2)
    assert (scores[:, 0] == [112, 109]).all()
    assert (scores[:, 1] + scores[:, 2] == 50).all()
    assert (scores[:, 3:] == 25).all()


def test_development_boundary_and_late_history():
    with pytest.raises(ValueError, match="Development"):
        replay([{"season": 2027}])
    time = datetime(2025, 10, 1, tzinfo=UTC)
    with pytest.raises(ValueError, match="history"):
        inputs(
            {
                "id": "a",
                "cutoff": time,
                "prior": {"home": ["b"]},
                "inputs": {"elo_gap": 0},
            },
            {"b": {"id": "b", "available": time}},
        )


def test_unavailable_overtime_history_is_never_fabricated():
    with pytest.raises(ValueError, match="overtime"):
        simulate(
            np.zeros(8), np.zeros((2, 8)), np.empty((0, 2)), np.random.default_rng(1)
        )
