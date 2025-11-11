import datetime
from db import get_conn


def compute_daily_stats():
    conn = get_conn()
    cur = conn.cursor()

    today = datetime.date.today()

    cur.execute("""
        SELECT
          branch_id,
          COUNT(*) as tickets_count,
          AVG(EXTRACT(EPOCH FROM (called_at - created_at))) as avg_wait_seconds,
          AVG(EXTRACT(EPOCH FROM (finished_at - served_at))) as avg_service_seconds
        FROM tickets
        WHERE created_at::date = %s
          AND called_at IS NOT NULL
          AND finished_at IS NOT NULL
        GROUP BY branch_id;
    """, (today,))

    rows = cur.fetchall()

    for branch_id, count, avg_wait, avg_service in rows:
        cur.execute("""
            INSERT INTO stats_daily (date, branch_id, tickets_count, avg_wait_seconds, avg_service_seconds)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (date, branch_id)
            DO UPDATE SET
              tickets_count = EXCLUDED.tickets_count,
              avg_wait_seconds = EXCLUDED.avg_wait_seconds,
              avg_service_seconds = EXCLUDED.avg_service_seconds;
        """, (today, branch_id, count, avg_wait, avg_service))

    conn.commit()
    cur.close()
    conn.close()
