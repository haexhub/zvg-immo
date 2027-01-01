# Plan

`runExternalEnrichmentTask` always calls `runExclusiveTask` with `queue: true`;
its `run` parameter goes away. No new queue, setting or UI.
