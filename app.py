from flask import Flask, request, send_file, render_template_string
import qrcode
import os
import uuid
from io import BytesIO
import base64

app = Flask(__name__)

# Create folder for QR codes
QR_FOLDER = 'qr_codes'
os.makedirs(QR_FOLDER, exist_ok=True)

# ===== HOME PAGE WITH QR GENERATOR =====
@app.route('/')
def home():
    return """
    <!DOCTYPE html>
    <html>
    <head>
        <title>DIGITS QR Code Generator</title>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
                min-height: 100vh;
                display: flex;
                justify-content: center;
                align-items: center;
                background: linear-gradient(135deg, #0f0c29, #302b63, #24243e);
                padding: 20px;
            }
            
            .container {
                background: rgba(255, 255, 255, 0.05);
                backdrop-filter: blur(20px);
                padding: 40px;
                border-radius: 30px;
                max-width: 450px;
                width: 100%;
                border: 1px solid rgba(255, 255, 255, 0.1);
                box-shadow: 0 25px 50px rgba(0, 0, 0, 0.5);
            }
            
            .logo {
                text-align: center;
                font-size: 48px;
                margin-bottom: 5px;
            }
            
            h1 {
                color: white;
                text-align: center;
                font-size: 24px;
                font-weight: 700;
                margin-bottom: 5px;
            }
            
            .subtitle {
                color: #aaa;
                text-align: center;
                font-size: 14px;
                margin-bottom: 30px;
            }
            
            .form-group {
                margin-bottom: 20px;
            }
            
            label {
                color: #ccc;
                display: block;
                margin-bottom: 8px;
                font-size: 14px;
                font-weight: 500;
            }
            
            input {
                width: 100%;
                padding: 15px;
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 12px;
                background: rgba(255, 255, 255, 0.08);
                color: white;
                font-size: 16px;
                transition: all 0.3s;
            }
            
            input:focus {
                outline: none;
                border-color: #00d4ff;
                background: rgba(255, 255, 255, 0.15);
            }
            
            input::placeholder {
                color: #666;
            }
            
            button {
                width: 100%;
                padding: 16px;
                border: none;
                border-radius: 12px;
                background: linear-gradient(135deg, #00d4ff, #7b2ffc);
                color: white;
                font-size: 18px;
                font-weight: 600;
                cursor: pointer;
                transition: transform 0.2s, box-shadow 0.2s;
            }
            
            button:hover {
                transform: scale(1.02);
                box-shadow: 0 0 30px rgba(0, 212, 255, 0.3);
            }
            
            button:active {
                transform: scale(0.98);
            }
            
            button:disabled {
                opacity: 0.6;
                cursor: not-allowed;
                transform: none;
            }
            
            .qr-result {
                margin-top: 30px;
                text-align: center;
                display: none;
                animation: fadeIn 0.5s ease;
            }
            
            .qr-result.show {
                display: block;
            }
            
            .qr-box {
                background: white;
                padding: 20px;
                border-radius: 20px;
                display: inline-block;
                box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
            }
            
            .qr-box img {
                max-width: 250px;
                width: 100%;
                height: auto;
                display: block;
            }
            
            .student-info {
                color: #ccc;
                margin-top: 15px;
                font-size: 14px;
                line-height: 1.8;
            }
            
            .student-info strong {
                color: white;
                font-size: 18px;
            }
            
            .student-info .section-label {
                color: #00d4ff;
                font-weight: 500;
            }
            
            .actions {
                margin-top: 20px;
                display: flex;
                gap: 10px;
                flex-wrap: wrap;
                justify-content: center;
            }
            
            .btn-download {
                display: inline-block;
                padding: 12px 30px;
                background: #00ff88;
                color: #0a0a1a;
                text-decoration: none;
                border-radius: 25px;
                font-weight: 600;
                font-size: 14px;
                transition: background 0.3s;
            }
            
            .btn-download:hover {
                background: #00cc66;
            }
            
            .btn-new {
                padding: 12px 30px;
                background: #ff6b6b;
                color: white;
                border: none;
                border-radius: 25px;
                font-weight: 600;
                font-size: 14px;
                cursor: pointer;
                transition: background 0.3s;
            }
            
            .btn-new:hover {
                background: #cc0000;
            }
            
            .instruction {
                background: rgba(255, 215, 0, 0.08);
                border: 1px solid rgba(255, 215, 0, 0.2);
                border-radius: 12px;
                padding: 15px;
                margin-top: 25px;
                font-size: 13px;
                color: #ffd700;
                text-align: left;
            }
            
            .instruction li {
                margin: 5px 0;
                list-style: none;
            }
            
            .instruction li::before {
                content: "📌 ";
            }
            
            .footer {
                text-align: center;
                color: #444;
                font-size: 12px;
                margin-top: 25px;
                padding-top: 20px;
                border-top: 1px solid rgba(255, 255, 255, 0.05);
            }
            
            .loading {
                display: inline-block;
                width: 20px;
                height: 20px;
                border: 3px solid rgba(255, 255, 255, 0.3);
                border-radius: 50%;
                border-top-color: #fff;
                animation: spin 1s ease-in-out infinite;
                vertical-align: middle;
                margin-right: 10px;
            }
            
            @keyframes spin {
                to { transform: rotate(360deg); }
            }
            
            @keyframes fadeIn {
                from {
                    opacity: 0;
                    transform: translateY(20px);
                }
                to {
                    opacity: 1;
                    transform: translateY(0);
                }
            }
            
            /* Responsive */
            @media (max-width: 480px) {
                .container {
                    padding: 25px;
                }
                
                h1 {
                    font-size: 20px;
                }
                
                .qr-box img {
                    max-width: 200px;
                }
            }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="logo">🎓</div>
            <h1>DIGITS QR Code</h1>
            <p class="subtitle">Generate your personal attendance QR code</p>
            
            <form id="qrForm" onsubmit="generateQR(event)">
                <div class="form-group">
                    <label>👤 Full Name</label>
                    <input 
                        type="text" 
                        id="name" 
                        placeholder="e.g., Juan Dela Cruz" 
                        required
                        autofocus
                    >
                </div>
                <div class="form-group">
                    <label>📚 Section</label>
                    <input 
                        type="text" 
                        id="section" 
                        placeholder="e.g., BSIT-2A" 
                        required
                    >
                </div>
                <button type="submit" id="generateBtn">🔲 Generate QR Code</button>
            </form>
            
            <div class="qr-result" id="qrResult">
                <div class="qr-box">
                    <img id="qrImage" src="" alt="QR Code">
                </div>
                <div class="student-info">
                    <strong id="displayName">-</strong><br>
                    <span class="section-label">📍</span> <span id="displaySection">-</span>
                </div>
                <div class="actions">
                    <a id="downloadLink" class="btn-download" download="digits_qr.png">💾 Download QR</a>
                    <button class="btn-new" onclick="resetForm()">🔄 New QR</button>
                </div>
            </div>
            
            <div class="instruction">
                <li><strong>For Students:</strong> Generate and save your QR code</li>
                <li>Show your QR code to the DIGITS officer at the event</li>
                <li>Bring your physical ID for verification</li>
            </div>
            
            <div class="footer">
                DIGITS Organization • QR Code Attendance System v2.0
            </div>
        </div>
        
        <script>
            async function generateQR(e) {
                e.preventDefault();
                
                const name = document.getElementById('name').value.trim();
                const section = document.getElementById('section').value.trim();
                const btn = document.getElementById('generateBtn');
                
                if (!name || !section) {
                    alert('Please fill in all fields');
                    return;
                }
                
                // Show loading state
                btn.disabled = true;
                btn.innerHTML = '<span class="loading"></span> Generating...';
                
                try {
                    const response = await fetch('/generate_qr', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name, section })
                    });
                    
                    const data = await response.json();
                    
                    if (data.error) {
                        alert(data.error);
                        btn.disabled = false;
                        btn.innerHTML = '🔲 Generate QR Code';
                        return;
                    }
                    
                    // Display QR code
                    document.getElementById('qrImage').src = data.qr_image;
                    document.getElementById('displayName').textContent = name;
                    document.getElementById('displaySection').textContent = section;
                    
                    // Setup download link
                    const downloadLink = document.getElementById('downloadLink');
                    downloadLink.href = data.qr_image;
                    downloadLink.download = `DIGITS_${name.replace(/\\s/g, '_')}_${section}.png`;
                    
                    // Show result and scroll to it
                    const resultDiv = document.getElementById('qrResult');
                    resultDiv.className = 'qr-result show';
                    resultDiv.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    
                } catch (error) {
                    alert('Error generating QR code. Please try again.');
                    console.error(error);
                } finally {
                    btn.disabled = false;
                    btn.innerHTML = '🔲 Generate QR Code';
                }
            }
            
            function resetForm() {
                document.getElementById('qrForm').reset();
                document.getElementById('qrResult').className = 'qr-result';
                document.getElementById('name').focus();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            
            // Auto-focus on name field
            document.addEventListener('DOMContentLoaded', function() {
                document.getElementById('name').focus();
            });
        </script>
    </body>
    </html>
    """

# ===== GENERATE QR CODE ENDPOINT =====
@app.route('/generate_qr', methods=['POST'])
def generate_qr():
    """Generate QR code with student name and section"""
    try:
        data = request.get_json()
        name = data.get('name', '').strip()
        section = data.get('section', '').strip()
        
        if not name or not section:
            return {'error': 'Name and section are required'}, 400
        
        # Create QR data (simple format: name|section)
        qr_data = f"{name}|{section}"
        
        # Generate QR code
        qr = qrcode.QRCode(
            version=4,
            error_correction=qrcode.constants.ERROR_CORRECT_H,
            box_size=10,
            border=4
        )
        qr.add_data(qr_data)
        qr.make(fit=True)
        
        # Create image with custom colors
        img = qr.make_image(fill_color="#1a1a2e", back_color="white")
        
        # Save to bytes
        buffer = BytesIO()
        img.save(buffer, format='PNG')
        buffer.seek(0)
        
        # Convert to base64 for display
        img_base64 = base64.b64encode(buffer.getvalue()).decode()
        
        return {
            'success': True,
            'qr_image': f'data:image/png;base64,{img_base64}',
            'name': name,
            'section': section
        }
        
    except Exception as e:
        return {'error': str(e)}, 500

# ===== RUN THE APP =====
if __name__ == '__main__':
    # Get port from environment variable (Render sets this)
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port)