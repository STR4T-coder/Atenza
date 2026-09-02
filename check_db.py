import sqlite3
import hashlib

DATABASE = 'data/digits_attendance.db'

def check_admin():
    conn = sqlite3.connect(DATABASE)
    cursor = conn.cursor()
    
    # Check all users
    cursor.execute("SELECT student_id, last_name, password_hash, is_admin FROM users")
    users = cursor.fetchall()
    
    print("=" * 50)
    try:
        print("USERS IN DATABASE")
    except Exception:
        print("USERS IN DATABASE")
    print("=" * 50)
    
    if not users:
        try:
            print("No users found in database!")
        except Exception:
            print("No users found")
    else:
        for user in users:
            print(f"Student ID: {user[0]}")
            print(f"Last Name: {user[1]}")
            print(f"Is Admin: {user[3]}")
            print("-" * 30)
    
    # Check specifically for admin
    cursor.execute("SELECT * FROM users WHERE student_id = 'ADMIN001'")
    admin = cursor.fetchone()
    
    print("=" * 50)
    if admin:
        try:
            print("Admin account EXISTS!")
        except Exception:
            print("Admin exists")
        print(f"   Student ID: {admin[1]}")
        print(f"   Last Name: {admin[2]}")
        print(f"   First Name: {admin[3]}")
        print(f"   Is Admin: {admin[11]}")
    else:
        try:
            print("Admin account DOES NOT EXIST!")
            print("   Creating admin account...")
        except Exception:
            print("Creating admin")
        create_admin(cursor)
        conn.commit()
        try:
            print("Admin account created!")
        except Exception:
            print("Created")
    
    conn.close()

def create_admin(cursor):
    """Create admin account manually"""
    password_hash = hashlib.sha256('admin123'.encode()).hexdigest()
    cursor.execute('''
        INSERT INTO users (student_id, last_name, first_name, section, year_level, gender, password_hash, is_admin, is_verified)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', ('ADMIN001', 'Admin', 'System', 'ADMIN', 'N/A', 'N/A', password_hash, 1, 1))
    try:
        print("Admin created: ADMIN001 / admin123")
    except Exception:
        print("Admin created")

if __name__ == "__main__":
    check_admin()