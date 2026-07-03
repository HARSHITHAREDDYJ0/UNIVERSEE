const { PrismaClient } = require('@prisma/client');
const csv = require('csv-parse');
const fs = require('fs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');
const path = require('path');

const prisma = new PrismaClient();

class BulkUploadService {
    constructor() {
        this.processingJobs = new Map();
    }

    // Stream CSV parsing for large files
    async parseCSVStream(filePath) {
        return new Promise((resolve, reject) => {
            const results = [];
            const errors = [];
            let rowCount = 0;

            const parser = csv.parse({
                columns: true,
                skip_empty_lines: true,
                trim: true
            });

            parser.on('readable', function() {
                let record;
                while (record = parser.read()) {
                    rowCount++;
                    
                    // Validate required fields
                    const validation = this.validateRow(record, rowCount);
                    if (validation.isValid) {
                        results.push({ ...record, rowNumber: rowCount });
                    } else {
                        errors.push({
                            rowNumber: rowCount,
                            data: record,
                            errors: validation.errors
                        });
                    }
                }
            }.bind(this));

            parser.on('error', (err) => {
                reject(new Error(`CSV parsing error: ${err.message}`));
            });

            parser.on('end', () => {
                resolve({
                    totalRows: rowCount,
                    validRows: results,
                    invalidRows: errors,
                    validCount: results.length,
                    invalidCount: errors.length
                });
            });

            fs.createReadStream(filePath).pipe(parser);
        });
    }

    // Validate individual CSV row
    validateRow(record, rowNumber) {
        const errors = [];
        const required = ['student_id', 'exam_id', 'exam_name', 'department', 'hall_name', 'seat_number', 'exam_date', 'exam_time'];

        // Check required fields
        required.forEach(field => {
            if (!record[field] || record[field].trim() === '') {
                errors.push(`Missing required field: ${field}`);
            }
        });

        // Validate date format
        if (record.exam_date && !this.isValidDate(record.exam_date)) {
            errors.push('Invalid exam_date format (use YYYY-MM-DD)');
        }

        // Validate time format
        if (record.exam_time && !this.isValidTime(record.exam_time)) {
            errors.push('Invalid exam_time format (use HH:MM)');
        }

        return {
            isValid: errors.length === 0,
            errors
        };
    }

    // Create bulk upload job
    async createBulkUploadJob(filename, totalRows, examSession, uploadedBy) {
        // Ensure uploader exists or create a default admin user
        let uploader = await prisma.user.findFirst({
            where: { id: uploadedBy }
        });

        if (!uploader) {
            // Create ADMIN role if not exists
            const adminRole = await prisma.role.upsert({
                where: { name: 'ADMIN' },
                update: {},
                create: { name: 'ADMIN' }
            });

            // Create default admin user if not exists
            uploader = await prisma.user.upsert({
                where: { id: 'admin' },
                update: {},
                create: {
                    id: 'admin',
                    email: 'admin@university.edu',
                    passwordHash: 'admin_hash',
                    fullName: 'System Administrator'
                }
            });

            // Assign ADMIN role
            await prisma.userRole.upsert({
                where: {
                    userId_roleId: {
                        userId: uploader.id,
                        roleId: adminRole.id
                    }
                },
                update: {},
                create: {
                    userId: uploader.id,
                    roleId: adminRole.id
                }
            });
        }

        return await prisma.bulkUploadJob.create({
            data: {
                filename,
                totalRows,
                examSession,
                uploadedBy: uploader.id,
                status: 'PENDING'
            }
        });
    }

    // Process bulk upload with background job simulation
    async processBulkUpload(jobId, validRows) {
        const job = await prisma.bulkUploadJob.findUnique({
            where: { id: jobId }
        });

        if (!job) {
            throw new Error('Job not found');
        }

        // Update job status
        await prisma.bulkUploadJob.update({
            where: { id: jobId },
            data: {
                status: 'PROCESSING',
                startedAt: new Date()
            }
        });

        let successCount = 0;
        let failedCount = 0;

        // Process in batches for better performance
        const batchSize = 10;
        for (let i = 0; i < validRows.length; i += batchSize) {
            const batch = validRows.slice(i, i + batchSize);
            
            for (const row of batch) {
                try {
                    await this.processHallTicketRow(row, jobId);
                    successCount++;
                    
                    // Log success
                    await this.createLog(jobId, row.rowNumber, row.student_id, row.exam_id, 'SUCCESS');
                    
                } catch (error) {
                    failedCount++;
                    console.error(`Error processing row ${row.rowNumber}:`, error);
                    
                    // Log failure
                    await this.createLog(jobId, row.rowNumber, row.student_id, row.exam_id, 'FAILED', error.message);
                }

                // Update progress
                await prisma.bulkUploadJob.update({
                    where: { id: jobId },
                    data: {
                        processedRows: successCount + failedCount,
                        successRows: successCount,
                        failedRows: failedCount
                    }
                });
            }
        }

        // Complete job
        await prisma.bulkUploadJob.update({
            where: { id: jobId },
            data: {
                status: successCount > 0 ? 'COMPLETED' : 'FAILED',
                completedAt: new Date(),
                errorSummary: failedCount > 0 ? `${failedCount} rows failed processing` : null
            }
        });

        return {
            jobId,
            totalProcessed: successCount + failedCount,
            successCount,
            failedCount
        };
    }

    // Process individual hall ticket row
    async processHallTicketRow(row, jobId) {
        return await prisma.$transaction(async (tx) => {
            // Find or create student
            let student = await tx.user.findFirst({
                where: {
                    OR: [
                        { id: row.student_id },
                        { rollNo: row.student_id }
                    ]
                }
            });

            if (!student) {
                student = await tx.user.create({
                    data: {
                        id: row.student_id,
                        email: `${row.student_id}@university.edu`,
                        passwordHash: await this.generateTempPassword(),
                        fullName: row.student_name || row.student_id,
                        rollNo: row.student_id
                    }
                });

                // Assign STUDENT role
                const studentRole = await tx.role.findFirst({ where: { name: 'STUDENT' } });
                if (studentRole) {
                    await tx.userRole.create({
                        data: {
                            userId: student.id,
                            roleId: studentRole.id
                        }
                    });
                }
            }

            // Find or create course
            let course = await tx.course.findFirst({
                where: { code: row.exam_id }
            });

            if (!course) {
                course = await tx.course.create({
                    data: {
                        id: row.exam_id,
                        code: row.exam_id,
                        name: row.exam_name,
                        semester: 1,
                        department: row.department
                    }
                });
            }

            // Find or create exam
            let exam = await tx.exam.findFirst({
                where: { courseId: course.id }
            });

            if (!exam) {
                const examDate = new Date(row.exam_date);
                const startTime = new Date(`${row.exam_date} ${row.exam_time}`);

                exam = await tx.exam.create({
                    data: {
                        courseId: course.id,
                        examType: 'REGULAR',
                        examDate,
                        startTime,
                        endTime: new Date(startTime.getTime() + 3 * 60 * 60 * 1000)
                    }
                });
            }

            // Check for existing hall ticket
            const existingTicket = await tx.hallTicket.findFirst({
                where: {
                    studentId: student.id,
                    examId: exam.id
                }
            });

            if (existingTicket) {
                throw new Error(`Hall ticket already exists for student ${student.id} and exam ${exam.id}`);
            }

            // Check seat uniqueness
            const existingSeat = await tx.hallTicket.findFirst({
                where: {
                    examId: exam.id,
                    hallName: row.hall_name,
                    seatNumber: row.seat_number
                }
            });

            if (existingSeat) {
                throw new Error(`Seat ${row.seat_number} in ${row.hall_name} already assigned`);
            }

            // Generate QR token and data
            const qrToken = this.generateQRToken();
            const qrData = {
                student_id: student.id,
                exam_id: exam.id,
                hall_ticket_id: qrToken,
                timestamp: new Date().toISOString(),
                signature: this.generateSignature(student.id, exam.id, qrToken)
            };

            // Create hall ticket
            const hallTicket = await tx.hallTicket.create({
                data: {
                    studentId: student.id,
                    examId: exam.id,
                    hallTicketNumber: row.qr_code_id || qrToken,
                    examSession: row.exam_session || 'Regular',
                    seatNumber: row.seat_number,
                    hallName: row.hall_name,
                    examDate: new Date(row.exam_date),
                    examTime: row.exam_time,
                    qrToken,
                    gate: row.gate,
                    block: row.block,
                    invigilatorName: row.invigilator_name,
                    bulkUploadJobId: jobId,
                    status: 'ACTIVE'
                }
            });

            // Create QR record
            const hallTicketQr = await tx.hallTicketQr.create({
                data: {
                    hallTicketId: hallTicket.id,
                    qrToken,
                    qrData: JSON.stringify(qrData),
                    signature: qrData.signature,
                    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days
                }
            });

            // Create exam seating record
            await tx.examSeating.create({
                data: {
                    examId: exam.id,
                    hallName: row.hall_name,
                    seatNumber: row.seat_number,
                    studentId: student.id,
                    gate: row.gate,
                    block: row.block
                }
            });

            // Generate QR image and PDF (async)
            setImmediate(async () => {
                try {
                    const qrImagePath = await this.generateQRImage(qrToken, JSON.stringify(qrData));
                    const pdfPath = await this.generateHallTicketPDF(hallTicket, student, exam, course);

                    // Update hall ticket with file paths
                    await prisma.hallTicket.update({
                        where: { id: hallTicket.id },
                        data: {
                            qrImagePath,
                            pdfPath
                        }
                    });
                } catch (error) {
                    console.error(`Error generating files for hall ticket ${hallTicket.id}:`, error);
                }
            });

            return hallTicket;
        });
    }

    // Generate QR image
    async generateQRImage(qrToken, qrData) {
        const qrDir = path.join(__dirname, '../../uploads/qr-codes');
        if (!fs.existsSync(qrDir)) {
            fs.mkdirSync(qrDir, { recursive: true });
        }

        const filename = `${qrToken}.png`;
        const filePath = path.join(qrDir, filename);

        await QRCode.toFile(filePath, qrData, {
            errorCorrectionLevel: 'M',
            type: 'png',
            quality: 0.92,
            margin: 1,
            color: {
                dark: '#000000',
                light: '#FFFFFF'
            }
        });

        return `/uploads/qr-codes/${filename}`;
    }

    // Generate hall ticket PDF
    async generateHallTicketPDF(hallTicket, student, exam, course) {
        const pdfDir = path.join(__dirname, '../../uploads/hall-tickets');
        if (!fs.existsSync(pdfDir)) {
            fs.mkdirSync(pdfDir, { recursive: true });
        }

        const filename = `hall-ticket-${hallTicket.qrToken}.pdf`;
        const filePath = path.join(pdfDir, filename);

        const doc = new PDFDocument({ margin: 50 });
        doc.pipe(fs.createWriteStream(filePath));

        // Header
        doc.fontSize(24).fillColor('#1e40af').text('UNIVERSITY HALL TICKET', { align: 'center' });
        doc.moveDown(0.5);
        doc.fontSize(18).fillColor('#374151').text(course.name, { align: 'center' });
        doc.moveDown(1);

        // Security watermark
        doc.fontSize(8).fillColor('#e5e7eb').text(`Security Token: ${hallTicket.qrToken}`, { align: 'right' });
        doc.moveDown(0.5);

        // Student Information
        doc.fontSize(16).fillColor('#1f2937').text('STUDENT INFORMATION', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(12).fillColor('#374151');
        doc.text(`Student Name: ${student.fullName}`);
        doc.text(`Roll Number: ${student.rollNo}`);
        doc.text(`Hall Ticket Number: ${hallTicket.hallTicketNumber}`);
        doc.text(`Department: ${course.department}`);
        doc.moveDown(1);

        // Exam Details
        doc.fontSize(16).fillColor('#1f2937').text('EXAMINATION DETAILS', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(12).fillColor('#374151');
        doc.text(`Subject: ${course.name}`);
        doc.text(`Course Code: ${course.code}`);
        doc.text(`Exam Date: ${hallTicket.examDate.toDateString()}`);
        doc.text(`Exam Time: ${hallTicket.examTime}`);
        doc.text(`Session: ${hallTicket.examSession}`);
        doc.moveDown(1);

        // Venue Information
        doc.fontSize(16).fillColor('#1f2937').text('VENUE DETAILS', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(12).fillColor('#374151');
        doc.text(`Examination Hall: ${hallTicket.hallName}`);
        doc.text(`Seat Number: ${hallTicket.seatNumber}`);
        if (hallTicket.gate) doc.text(`Gate: ${hallTicket.gate}`);
        if (hallTicket.block) doc.text(`Block: ${hallTicket.block}`);
        if (hallTicket.invigilatorName) doc.text(`Invigilator: ${hallTicket.invigilatorName}`);
        doc.moveDown(1);

        // QR Code section
        doc.fontSize(16).fillColor('#1f2937').text('VERIFICATION QR CODE', { underline: true });
        doc.moveDown(0.5);
        doc.rect(50, doc.y, 100, 100).stroke();
        doc.fontSize(10).fillColor('#6b7280').text('QR Code\n(Scan for verification)', 55, doc.y + 35);
        doc.fontSize(10).fillColor('#374151');
        doc.text(`Token: ${hallTicket.qrToken}`, 170, doc.y - 65);
        doc.text(`Generated: ${new Date().toLocaleDateString()}`, 170, doc.y - 50);
        doc.text(`Status: ${hallTicket.status}`, 170, doc.y - 35);
        doc.moveDown(3);

        // Instructions
        doc.fontSize(14).fillColor('#dc2626').text('IMPORTANT INSTRUCTIONS', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(10).fillColor('#374151');
        const instructions = [
            '1. Bring this hall ticket to the examination hall (printed copy required)',
            '2. Carry a valid photo ID (Student ID card, Aadhar card, or Passport)',
            '3. Report to the examination hall 30 minutes before the scheduled time',
            '4. Mobile phones and electronic devices are strictly prohibited',
            '5. Use only blue or black ink pens for writing',
            '6. Do not write anything on this hall ticket',
            '7. Follow all examination rules and regulations',
            '8. Contact the examination office for any queries'
        ];

        instructions.forEach(instruction => {
            doc.text(instruction);
            doc.moveDown(0.3);
        });

        // Footer
        doc.fontSize(8).fillColor('#6b7280');
        doc.text('This is a computer-generated hall ticket. No signature required.', { align: 'center' });
        doc.text(`Generated on: ${new Date().toLocaleString()}`, { align: 'center' });

        doc.end();

        return `/uploads/hall-tickets/${filename}`;
    }

    // Create processing log
    async createLog(jobId, rowNumber, studentId, examId, status, errorMessage = null) {
        return await prisma.bulkUploadLog.create({
            data: {
                bulkUploadJobId: jobId,
                rowNumber,
                studentId,
                examId,
                status,
                errorMessage
            }
        });
    }

    // Get job status
    async getJobStatus(jobId) {
        return await prisma.bulkUploadJob.findUnique({
            where: { id: jobId },
            include: {
                logs: {
                    orderBy: { rowNumber: 'asc' }
                }
            }
        });
    }

    // Get failed rows for download
    async getFailedRows(jobId) {
        const logs = await prisma.bulkUploadLog.findMany({
            where: {
                bulkUploadJobId: jobId,
                status: 'FAILED'
            },
            orderBy: { rowNumber: 'asc' }
        });

        return logs.map(log => ({
            rowNumber: log.rowNumber,
            studentId: log.studentId,
            examId: log.examId,
            error: log.errorMessage
        }));
    }

    // Lock hall tickets for exam
    async lockHallTicketsForExam(examId) {
        return await prisma.hallTicket.updateMany({
            where: {
                examId,
                status: 'ACTIVE'
            },
            data: {
                isLocked: true,
                lockedAt: new Date(),
                status: 'LOCKED'
            }
        });
    }

    // Utility functions
    generateQRToken() {
        return crypto.randomBytes(16).toString('hex').toUpperCase();
    }

    generateSignature(studentId, examId, qrToken) {
        const data = `${studentId}:${examId}:${qrToken}`;
        return crypto.createHmac('sha256', process.env.QR_SECRET || 'default-secret').update(data).digest('hex');
    }

    async generateTempPassword() {
        return crypto.createHash('sha256').update(`temp_${Date.now()}`).digest('hex');
    }

    isValidDate(dateString) {
        const regex = /^\d{4}-\d{2}-\d{2}$/;
        if (!regex.test(dateString)) return false;
        const date = new Date(dateString);
        return date instanceof Date && !isNaN(date);
    }

    isValidTime(timeString) {
        const regex = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;
        return regex.test(timeString);
    }
}

module.exports = new BulkUploadService();