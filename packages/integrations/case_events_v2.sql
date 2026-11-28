-- Upgrade an existing case_events table. Preserve the original event type codes.
ALTER TABLE case_events MODIFY COLUMN event_type Enum8(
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
    );
