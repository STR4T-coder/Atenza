import os
import psycopg2
import psycopg2.extras

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

DATABASE_URL = os.environ.get('DATABASE_URL')

def get_conn():
    if not DATABASE_URL:
        raise SystemExit("DATABASE_URL is not set.")
    url = DATABASE_URL
    if 'sslmode' not in url and url.startswith(('postgres://', 'postgresql://')):
        _host = url.split('@')[-1].split('?')[0].split(':')[0] if '@' in url else ''
        if _host not in ('localhost', '127.0.0.1', '::1'):
            sep = '&' if '?' in url else '?'
            url = f"{url}{sep}sslmode=require"
    return psycopg2.connect(url, cursor_factory=psycopg2.extras.DictCursor)

def check_database():
    try:
        conn = get_conn()
        cursor = conn.cursor()

        print("=" * 60)
        print("DATABASE CHECK")
        print("=" * 60)

        cursor.execute("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'events'")
        if cursor.fetchone()[0]:
            print("Events table exists")

            cursor.execute("SELECT COUNT(*) FROM events")
            count = cursor.fetchone()[0]
            print(f"Total events: {count}")

            if count > 0:
                print("\nALL EVENTS:")
                cursor.execute("SELECT event_id, event_name, event_date, status FROM events")
                events = cursor.fetchall()
                for event in events:
                    print(f"  - {event['event_id']}: {event['event_name']} | {event['event_date']} | Status: {event['status']}")
            else:
                print("No events found in database!")
        else:
            print("Events table does not exist!")

        print("\n" + "=" * 60)

        cursor.execute("SELECT COUNT(*) FROM users")
        user_count = cursor.fetchone()[0]
        print(f"Total users: {user_count}")

        conn.close()

    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    check_database()