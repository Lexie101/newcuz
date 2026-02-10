const express = require('express');
const mongoose = require('mongoose');
const http = require('http');
const socketIo = require('socket.io');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const path = require('path');
const nodemailer = require('nodemailer');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 3001;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/bustracker';
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';

// Email configuration
const transporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD
    }
});

// Test email connection
transporter.verify((error, success) => {
    if (error) {
        console.log('Email transporter error:', error);
    } else {
        console.log('Email transporter is ready');
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/css', express.static(path.join(__dirname, '..', 'css')));
app.use('/js', express.static(path.join(__dirname, '..', 'js')));
app.use('/img', express.static(path.join(__dirname, '..', 'img')));

// MongoDB Schemas
const userSchema = new mongoose.Schema({
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['admin', 'driver', 'student'], required: true },
    name: { type: String },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now }
});

const locationSchema = new mongoose.Schema({
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    driverEmail: { type: String, required: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    accuracy: { type: Number },
    timestamp: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true }
});

const delaySchema = new mongoose.Schema({
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    driverEmail: { type: String, required: true },
    delayMinutes: { type: Number, required: true },
    reason: { type: String, default: 'Traffic' },
    message: { type: String },
    timestamp: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true }
});

const etaSchema = new mongoose.Schema({
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    driverEmail: { type: String, required: true },
    destination: { type: String, required: true },
    eta: { type: Date, required: true },
    timestamp: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true }
});

const otpSchema = new mongoose.Schema({
    email: { type: String, required: true },
    otp: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const Location = mongoose.model('Location', locationSchema);
const Delay = mongoose.model('Delay', delaySchema);
const ETA = mongoose.model('ETA', etaSchema);
const OTP = mongoose.model('OTP', otpSchema);

// In-memory guard to prevent concurrent OTP sends for same email
const ongoingOtpRequests = new Set();
// JWT Middleware
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid token' });
        }
        req.user = user;
        next();
    });
};

// MongoDB Connection
async function connectDB() {
    try {
        await mongoose.connect(MONGODB_URI, {
            useNewUrlParser: true,
            useUnifiedTopology: true,
        });
        console.log('MongoDB connected successfully.');
        
        // Create default admin user if not exists

      
     const adminExists = await User.findOne({ role: 'admin' });

if (!adminExists) {
    const hashedPassword = await bcrypt.hash('lexie', 10);

    await User.create({
        email: 'jacobmusungwa@gmail.com',
        password: hashedPassword,
        role: 'admin',
        name: 'System Administrator'
    });

    console.log('Default admin user created: jacobmusungwa@gmail.com / lexie');
}

        
        // Create Jacob’s admin account
// const jacobExists = await User.findOne({ email: 'jacobmusungwa@gmail.com', role: 'admin' });
// if (!jacobExists) {
//     const hashedPassword = await bcrypt.hash('lexie', 10);
//     await User.create({
//         email: 'jacobmusungwa@gmail.com',
//         password: hashedPassword,
//         role: 'admin',
//         name: 'JACOB Musungwa'
//     });
//     console.log('Custom admin user created: jacobmusungwa@gmail.com / lexie');
// }
    } catch (err) {
        console.error('MongoDB connection error:', err);
        process.exit(1);
    }
}

// Authentication Routes
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password, role } = req.body;
        
        console.log(`Login attempt - Email: ${email}, Role: ${role}`);
        
        // Check for hardcoded admin credentials
        if (role === 'admin') {
            if (email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
                // Generate JWT token for admin
                const token = jwt.sign(
                    { email: process.env.ADMIN_EMAIL, role: 'admin' },
                    JWT_SECRET,
                    { expiresIn: '24h' }
                );
                
                console.log(`Admin login successful for ${email}`);
                return res.json({
                    token,
                    user: {
                        email: process.env.ADMIN_EMAIL,
                        role: 'admin',
                        name: 'Administrator'
                    }
                });
            } else {
                console.log(`Admin login failed for ${email} - invalid credentials`);
                return res.status(401).json({ error: 'Invalid admin credentials' });
            }
        }
        
        // For drivers and students, check the database
        let user = null;
        let dbAvailable = true;
        
        try {
            user = await User.findOne({ email, role, isActive: true });
        } catch (dbError) {
            console.warn(`Database error during login attempt for ${email}:`, dbError.message);
            dbAvailable = false;
        }
        
        if (!user && dbAvailable) {
            console.log(`User not found in DB: ${email}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        if (!user && !dbAvailable && role === 'driver') {
            // For drivers: if DB is down, allow login if client provides valid credentials
            // This is a fallback mechanism - the driver must be previously added
            // Client can validate against localStorage drivers and send confirmation
            console.log(`DB unavailable. For driver ${email}, attempting offline authentication`);
            
            // Create a temporary user object for offline driver
            // The client will have validated the email/password against localStorage
            user = {
                _id: email, // Use email as ID for offline mode
                email,
                role: 'driver',
                name: email.split('@')[0]
            };
        } else if (!user) {
            console.log(`User not found and DB check failed: ${email}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        
        // Check password if user exists in DB
        if (dbAvailable && user) {
            try {
                const isValidPassword = await bcrypt.compare(password, user.password);
                if (!isValidPassword) {
                    console.log(`Invalid password for ${email}`);
                    return res.status(401).json({ error: 'Invalid credentials' });
                }
            } catch (pwdError) {
                console.error(`Password comparison error for ${email}:`, pwdError);
                return res.status(401).json({ error: 'Invalid credentials' });
            }
        }
        
        // Generate JWT token
        const token = jwt.sign(
            { userId: user._id, email: user.email, role: user.role },
            JWT_SECRET,
            { expiresIn: '24h' }
        );
        
        console.log(`Login successful for ${email} (${role}) - DB available: ${dbAvailable}`);
        res.json({
            token,
            user: {
                id: user._id,
                email: user.email,
                role: user.role,
                name: user.name
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.post('/api/auth/student-login', async (req, res) => {
    const { email } = req.body || {};

    if (!email || !email.endsWith('@students.cavendish.co.zm')) {
        return res.status(401).json({ error: 'Please use your student email address' });
    }

    // Prevent concurrent OTP sends for the same email in this server instance
    if (ongoingOtpRequests.has(email)) {
        console.log(`OTP send already in progress for ${email}`);
        return res.status(429).json({ error: 'OTP request in progress. Please wait.' });
    }

    ongoingOtpRequests.add(email);
    try {
        // If an active OTP already exists, don't send another
        const existingOTP = await OTP.findOne({
            email,
            expiresAt: { $gt: new Date() }
        });

        if (existingOTP) {
            console.log(`Active OTP already exists for ${email}, not sending new one`);
            return res.status(429).json({ error: 'An OTP has already been sent. Please check your email or wait before requesting a new one.' });
        }

        // Generate 6-digit OTP and persist it
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes expiry

        // Remove expired OTPs and insert the new one
        await OTP.deleteOne({ email });
        await OTP.create({ email, otp, expiresAt });

        // Prepare email
        const mailOptions = {
            from: process.env.EMAIL_USER,
            to: email,
            subject: 'Cavendish Bus Tracker - Your OTP Code',
            html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                    <div style="background: linear-gradient(135deg, #1e9b8c, #0a7c8e); padding: 20px; text-align: center; color: white; border-radius: 8px 8px 0 0;">
                        <h2>Cavendish Bus Tracker</h2>
                    </div>
                    <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px;">
                        <p>Hello Student,</p>
                        <p>Your One-Time Password (OTP) for login is:</p>
                        <div style="background: white; border: 2px solid #1e9b8c; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0;">
                            <h1 style="color: #1e9b8c; letter-spacing: 5px; margin: 0;">${otp}</h1>
                        </div>
                        <p style="color: #666;">This OTP is valid for <strong>5 minutes</strong>.</p>
                        <p style="color: #666;">If you did not request this code, please ignore this email.</p>
                        <hr style="border: none; border-top: 1px solid #ddd; margin: 20px 0;">
                        <p style="color: #999; font-size: 12px; text-align: center;">© 2026 Cavendish University. All rights reserved.</p>
                    </div>
                </div>
            `
        };

        try {
            await transporter.sendMail(mailOptions);
            console.log(`OTP sent to ${email}: ${otp}`);
            return res.json({ message: 'OTP sent to your student email' });
        } catch (emailError) {
            console.error('Email sending error:', emailError);
            // Roll back OTP record on failure to avoid stale active codes
            try { await OTP.deleteOne({ email }); } catch (e) { /* ignore */ }
            return res.status(500).json({ error: 'Failed to send OTP. Please check email configuration.', details: emailError.message });
        }
    } catch (error) {
        console.error('Student login error:', error);
        return res.status(500).json({ error: 'Internal server error' });
    } finally {
        ongoingOtpRequests.delete(email);
    }
});

app.post('/api/auth/verify-otp', async (req, res) => {
    try {
        const { email, otp } = req.body;
        
        // Validate email domain
        if (!email.endsWith('@students.cavendish.co.zm')) {
            return res.status(401).json({ error: 'Invalid email' });
        }
        
        // Find OTP record
        const otpRecord = await OTP.findOne({ email });
        
        if (!otpRecord) {
            return res.status(401).json({ error: 'OTP not found. Please request a new OTP.' });
        }
        
        // Check if OTP has expired
        if (new Date() > otpRecord.expiresAt) {
            await OTP.deleteOne({ email });
            return res.status(401).json({ error: 'OTP has expired. Please request a new OTP.' });
        }
        
        // Check max attempts
        if (otpRecord.attempts >= otpRecord.maxAttempts) {
            await OTP.deleteOne({ email });
            return res.status(401).json({ error: 'Too many attempts. Please request a new OTP.' });
        }
        
        // Verify OTP
        if (otpRecord.otp !== otp) {
            // Increment attempts
            otpRecord.attempts += 1;
            await otpRecord.save();
            
            const remainingAttempts = otpRecord.maxAttempts - otpRecord.attempts;
            return res.status(401).json({ 
                error: `Invalid OTP. ${remainingAttempts} attempts remaining.` 
            });
        }
        
        // OTP is valid - delete it and generate JWT token
        await OTP.deleteOne({ email });
        
        const token = jwt.sign(
            { email, role: 'student' },
            JWT_SECRET,
            { expiresIn: '24h' }
        );
        
        res.json({
            token,
            user: {
                email,
                role: 'student'
            }
        });
    } catch (error) {
        console.error('OTP verification error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Driver Management Routes (Admin only)
app.post('/api/drivers', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }

        // Ensure DB is connected before attempting writes
        const dbConnected = mongoose.connection.readyState === 1;
        if (!dbConnected) {
            console.warn('Attempt to add driver while DB is not connected');
            return res.status(503).json({ error: 'Database unavailable. Please try again later.' });
        }
        
        const { email, password, name } = req.body;
        
        // Validate payload
        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        // Check if driver already exists
        const existingDriver = await User.findOne({ email });
        if (existingDriver) {
            return res.status(409).json({ error: 'Driver already exists' });
        }
        
        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);
        
        // Create driver
        const driver = await User.create({
            email,
            password: hashedPassword,
            role: 'driver',
            name: name || email.split('@')[0]
        });
        
        const payload = {
            id: driver._id,
            email: driver.email,
            name: driver.name,
            role: driver.role
        };

        // Emit to admins that drivers updated
        try {
            io.to('admins').emit('driversUpdated', { action: 'create', driver: payload });
        } catch (emitErr) {
            console.warn('Failed to emit driversUpdated (create):', emitErr.message);
        }

        // Send a welcome email to the driver with credentials so they can sign in immediately
        (async () => {
            try {
                const mailOptions = {
                    from: process.env.EMAIL_USER,
                    to: driver.email,
                    subject: 'Your Cavendish Bus Tracker account',
                    html: `
                        <p>Hello ${driver.name || ''},</p>
                        <p>An account has been created for you on the Cavendish Bus Tracker platform.</p>
                        <p><strong>Email:</strong> ${driver.email}</p>
                        <p><strong>Password:</strong> ${req.body.password}</p>
                        <p>You can sign in at <a href="${process.env.APP_URL || 'http://localhost:3001'}/driver.html">Driver portal</a>.</p>
                        <p>Please change your password after signing in.</p>
                    `
                };

                await transporter.sendMail(mailOptions);
                console.log(`Welcome email sent to driver ${driver.email}`);
            } catch (mailErr) {
                console.warn('Failed to send welcome email to driver:', mailErr.message);
            }
        })();

        res.status(201).json(payload);
    } catch (error) {
        console.error('Create driver error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/drivers', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }
        
        const drivers = await User.find({ role: 'driver', isActive: true })
            .select('-password')
            .sort({ createdAt: -1 });
        
        res.json(drivers);
    } catch (error) {
        console.error('Get drivers error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.delete('/api/drivers/:id', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }
        
        await User.findByIdAndUpdate(req.params.id, { isActive: false });
        // Notify admins
        try {
            io.to('admins').emit('driversUpdated', { action: 'delete', id: req.params.id });
        } catch (emitErr) {
            console.warn('Failed to emit driversUpdated (delete):', emitErr.message);
        }

        res.json({ message: 'Driver removed successfully' });
    } catch (error) {
        console.error('Delete driver error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Admin can impersonate a driver to assist with testing or troubleshooting
app.post('/api/drivers/:id/impersonate', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }

        const driver = await User.findById(req.params.id);
        if (!driver) return res.status(404).json({ error: 'Driver not found' });

        // Generate a short-lived token for the driver
        const token = jwt.sign({ userId: driver._id, email: driver.email, role: 'driver' }, JWT_SECRET, { expiresIn: '1h' });

        res.json({ token, user: { id: driver._id, email: driver.email, role: 'driver', name: driver.name } });
    } catch (error) {
        console.error('Impersonate driver error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Location Routes
app.post('/api/locations', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'driver') {
            return res.status(403).json({ error: 'Driver access required' });
        }
        
        const { latitude, longitude, accuracy } = req.body;
        
        // Deactivate previous locations for this driver
        await Location.updateMany(
            { driverId: req.user.userId, isActive: true },
            { isActive: false }
        );
        
        // Create new location
        const location = await Location.create({
            driverId: req.user.userId,
            driverEmail: req.user.email,
            latitude,
            longitude,
            accuracy
        });
        
        console.log(`Location saved for ${req.user.email}: ${latitude}, ${longitude} (acc ${accuracy}m)`);
        
        // Emit to students and admins rooms only
        io.to('students').emit('locationUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            latitude,
            longitude,
            accuracy,
            timestamp: location.timestamp
        });
        io.to('admins').emit('locationUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            latitude,
            longitude,
            accuracy,
            timestamp: location.timestamp
        });
        
        res.status(201).json(location);
    } catch (error) {
        console.error('Location update error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/locations/active', async (req, res) => {
    try {
        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
        
        const activeLocations = await Location.find({
            isActive: true,
            timestamp: { $gte: fiveMinutesAgo }
        }).sort({ timestamp: -1 });
        
        res.json(activeLocations);
    } catch (error) {
        console.error('Get active locations error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// Delay Management Routes
app.post('/api/delays', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'driver') {
            return res.status(403).json({ error: 'Driver access required' });
        }
        
        const { delayMinutes, reason, message } = req.body;
        
        // Clear previous delays for this driver
        await Delay.updateMany(
            { driverId: req.user.userId, isActive: true },
            { isActive: false }
        );
        
        // Create new delay
        const delay = await Delay.create({
            driverId: req.user.userId,
            driverEmail: req.user.email,
            delayMinutes,
            reason: reason || 'Traffic',
            message
        });
        
        // Broadcast to students and admins rooms only
        io.to('students').emit('delayUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            delayMinutes,
            reason: reason || 'Traffic',
            message,
            timestamp: delay.timestamp
        });
        io.to('admins').emit('delayUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            delayMinutes,
            reason: reason || 'Traffic',
            message,
            timestamp: delay.timestamp
        });
        
        res.status(201).json(delay);
    } catch (error) {
        console.error('Create delay error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/delays/active', async (req, res) => {
    try {
        const activeDelays = await Delay.find({ isActive: true });
        res.json(activeDelays);
    } catch (error) {
        console.error('Get active delays error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.delete('/api/delays/:driverId', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'driver') {
            return res.status(403).json({ error: 'Driver access required' });
        }
        
        await Delay.updateMany(
            { driverId: req.user.userId, isActive: true },
            { isActive: false }
        );
        
        io.emit('delayCleared', {
            driverId: req.user.userId,
            driverEmail: req.user.email
        });
        
        res.json({ message: 'Delay cleared' });
    } catch (error) {
        console.error('Delete delay error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ETA Management Routes
app.post('/api/eta', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'driver') {
            return res.status(403).json({ error: 'Driver access required' });
        }
        
        const { destination, etaMinutes } = req.body;
        
        if (!destination || !etaMinutes) {
            return res.status(400).json({ error: 'Destination and ETA minutes required' });
        }
        
        // Clear previous ETA for this driver
        await ETA.updateMany(
            { driverId: req.user.userId, isActive: true },
            { isActive: false }
        );
        
        // Create new ETA
        const etaTime = new Date(Date.now() + etaMinutes * 60 * 1000);
        const eta = await ETA.create({
            driverId: req.user.userId,
            driverEmail: req.user.email,
            destination,
            eta: etaTime
        });
        
        // Broadcast to students and admins rooms only
        io.to('students').emit('etaUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            destination,
            eta: etaTime,
            timestamp: eta.timestamp
        });
        io.to('admins').emit('etaUpdate', {
            driverId: req.user.userId,
            driverEmail: req.user.email,
            destination,
            eta: etaTime,
            timestamp: eta.timestamp
        });
        
        res.status(201).json(eta);
    } catch (error) {
        console.error('Create ETA error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.get('/api/eta/active', async (req, res) => {
    try {
        const activeETAs = await ETA.find({ isActive: true });
        res.json(activeETAs);
    } catch (error) {
        console.error('Get active ETAs error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

app.delete('/api/eta', authenticateToken, async (req, res) => {
    try {
        if (req.user.role !== 'driver') {
            return res.status(403).json({ error: 'Driver access required' });
        }
        
        await ETA.updateMany(
            { driverId: req.user.userId, isActive: true },
            { isActive: false }
        );
        
        io.emit('etaCleared', {
            driverId: req.user.userId,
            driverEmail: req.user.email
        });
        
        res.json({ message: 'ETA cleared' });
    } catch (error) {
        console.error('Delete ETA error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});


io.on('connection', (socket) => {
    console.log('Client connected:', socket.id, 'from', socket.handshake.address);
    
    socket.on('joinRoom', (room) => {
        socket.join(room);
        console.log(`Client ${socket.id} joined room: ${room}`);
    });
    
    socket.on('disconnect', (reason) => {
        console.log('Client disconnected:', socket.id, 'reason:', reason);
    });

    socket.on('error', (err) => {
        console.warn('Socket error on', socket.id, err && err.message ? err.message : err);
    });

    socket.on('connect_error', (err) => {
        console.warn('Socket connect_error for', socket.id, err && err.message ? err.message : err);
    });
});

// Development: debug endpoint to emit fake socket events (only active when NODE_ENV=development)
if (process.env.NODE_ENV === 'development') {
    app.post('/api/debug/emit-location', (req, res) => {
        try {
            const data = req.body;
            io.to('students').emit('locationUpdate', data);
            io.to('admins').emit('locationUpdate', data);
            return res.json({ message: 'Emitted locationUpdate', data });
        } catch (err) {
            console.error('Debug emit error:', err);
            return res.status(500).json({ error: 'Emit failed' });
        }
    });

    app.post('/api/debug/emit-delay', (req, res) => {
        try {
            const data = req.body;
            io.to('students').emit('delayUpdate', data);
            io.to('admins').emit('delayUpdate', data);
            return res.json({ message: 'Emitted delayUpdate', data });
        } catch (err) {
            console.error('Debug emit error:', err);
            return res.status(500).json({ error: 'Emit failed' });
        }
    });

    app.post('/api/debug/emit-eta', (req, res) => {
        try {
            const data = req.body;
            io.to('students').emit('etaUpdate', data);
            io.to('admins').emit('etaUpdate', data);
            return res.json({ message: 'Emitted etaUpdate', data });
        } catch (err) {
            console.error('Debug emit error:', err);
            return res.status(500).json({ error: 'Emit failed' });
        }
    });
}

// Debug endpoint to check DB connection (for development only)
app.get('/api/debug/db', (req, res) => {
    try {
        const state = mongoose.connection.readyState; // 0=disconnected,1=connected
        res.json({ connected: state === 1, state, host: MONGODB_URI });
    } catch (err) {
        console.error('DB debug error:', err);
        res.status(500).json({ error: 'DB debug failed', details: err.message });
    }
});

// Serve static files
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Start server
connectDB().then(() => {
    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
});
