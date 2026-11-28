CREATE TABLE IF NOT EXISTS case_events
(
    event_id UUID,
    case_id UUID,
    ticket_id Nullable(UUID),
    building_id Nullable(UUID),
    city LowCardinality(Nullable(String)),
    event_type Enum8(
        'case_opened' = 1,
        'case_resolved' = 2,
        'case_reopened' = 3,
        'ticket_linked' = 4,
        'scope_widened' = 5,
        'playbook_step_completed' = 6,
        'guest_updated' = 7,
        'approval_requested' = 8,
        'approval_decided' = 9,
        'ticket_updated' = 10,
        'confirmation_requested' = 11,
        'confirmation_received' = 12,
        'staff_handover' = 13,
        'safety_paged' = 14,
        'action_queued' = 15,
        'ticket_escalated' = 16,
        'timer_elapsed' = 17
    ),
    scope Nullable(Enum8('reservation' = 1, 'unit' = 2, 'multi_unit' = 3)),
    occurred_at DateTime64(3, 'UTC')
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(occurred_at)
ORDER BY (occurred_at, case_id, event_id)
TTL toDateTime(occurred_at) + INTERVAL 90 DAY DELETE;

-- Provision the application user separately and grant only INSERT on this table.
