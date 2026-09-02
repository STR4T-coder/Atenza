import sqlite3

DATABASE = 'data/digits_attendance.db'

def check_database():
    try:
        conn = sqlite3.connect(DATABASE)
        cursor = conn.cursor()
        
        print("=" * 60)
        print("📊 DATABASE CHECK")
        print("=" * 60)
        
        # Check if events table exists
        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='events'")
        if cursor.fetchone():
            print("✅ Events table exists")
            
            # Count events
            cursor.execute("SELECT COUNT(*) FROM events")
            count = cursor.fetchone()[0]
            print(f"📅 Total events: {count}")
            
            # Show all events
            if count > 0:
                print("\n📋 ALL EVENTS:")
                cursor.execute("SELECT event_id, event_name, event_date, status FROM events")
                events = cursor.fetchall()
                for event in events:
                    print(f"  - {event[0]}: {event[1]} | {event[2]} | Status: {event[3]}")
            else:
                print("❌ No events found in database!")
        else:
            print("❌ Events table does not exist!")
        
        print("\n" + "=" * 60)
        
        # Check users
        cursor.execute("SELECT COUNT(*) FROM users")
        user_count = cursor.fetchone()[0]
        print(f"👤 Total users: {user_count}")
        
        conn.close()
        
    except Exception as e:
        print(f"❌ Error: {e}")

if __name__ == "__main__":
    check_database()