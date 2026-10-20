CREATE TABLE IF NOT EXISTS mock_ticket_applications (
  tool_call_id TEXT PRIMARY KEY REFERENCES tool_calls(id),
  ticket_id TEXT NOT NULL REFERENCES mock_tickets(ticket_id),
  status TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO mock_ticket_applications (tool_call_id, ticket_id, status, comment, applied_at)
SELECT applied_by_tool_call, ticket_id, status, comment, updated_at
FROM mock_tickets
WHERE applied_by_tool_call IS NOT NULL
ON CONFLICT (tool_call_id) DO NOTHING;
