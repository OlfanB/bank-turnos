import time
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from analytics import compute_daily_stats

if __name__ == "__main__":
    print("Worker stats iniciado", flush=True)
    while True:
        try:
            compute_daily_stats()
            print("Stats recalculadas", flush=True)
        except Exception as e:
            print("Error calculando stats:", e, flush=True)
        time.sleep(60)
