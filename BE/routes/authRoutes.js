const express = require("express");
const router = express.Router();
const db = require("../config/db"); 
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt"); // Thêm thư viện bcrypt
const { authenticateToken, authenticateTokenAPI } = require("../middleware/authMiddleware"); 

// [POST] Đăng nhập
router.post("/login", (req, res) => {
    const { TenTaiKhoan, MatKhau } = req.body;

    if (!TenTaiKhoan || !MatKhau) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập đầy đủ tài khoản và mật khẩu" });
    }

    const sql = `
        SELECT TK.*, VT.TenVaiTro, ND.TenNguoiDung 
        FROM TAIKHOAN TK
        LEFT JOIN VAITRO VT ON TK.MaVaiTro = VT.MaVaiTro
        LEFT JOIN NGUOIDUNG ND ON TK.MaNguoiDung = ND.MaNguoiDung
        WHERE TK.TenTaiKhoan = ?
    `;

    // CHÚ Ý: Thêm 'async' vào đây để dùng được await bcrypt
    db.query(sql, [TenTaiKhoan], async (err, results) => {
        if (err) return res.status(500).json({ success: false, message: err.message });

        // 1. Kiểm tra tài khoản tồn tại
        if (results.length === 0) {
            return res.status(401).json({ success: false, message: "Sai tài khoản hoặc mật khẩu" });
        }

        const user = results[0];

        try {
            // 2. SO SÁNH MẬT KHẨU BẰNG BCRYPT
            const isMatch = await bcrypt.compare(MatKhau, user.MatKhau);
            
            if (!isMatch) {
                return res.status(401).json({ success: false, message: "Sai tài khoản hoặc mật khẩu" });
            }

            // 3. Kiểm tra tình trạng tài khoản
            if (user.TinhTrang !== 'Active') {
                return res.status(403).json({ success: false, message: "Tài khoản đã bị khóa" });
            }

            // 4. Tạo JWT Token
            const jwtSecret = process.env.JWT_SECRET || "secret_key";
            const token = jwt.sign(
                { 
                    id: user.MaTaiKhoan, 
                    username: user.TenTaiKhoan, 
                    MaTaiKhoan: user.MaTaiKhoan,
                    role: user.MaVaiTro, 
                    roleName: user.TenVaiTro,
                    name: user.TenNguoiDung,
                    avatar: null 
                },
                jwtSecret,
                { expiresIn: "1d" }
            );

            // 5. Lưu token vào cookie
            res.cookie("token", token, {
                httpOnly: true, 
                secure: process.env.NODE_ENV === "production", 
                maxAge: 24 * 60 * 60 * 1000 
            });

            // 6. Trả về phản hồi cho Frontend
            res.json({
                success: true,
                message: "Đăng nhập thành công",
                token: token,
                role: user.MaVaiTro, 
                user: {
                    MaTaiKhoan: user.MaTaiKhoan,
                    TenTaiKhoan: user.TenTaiKhoan,
                    TenNguoiDung: user.TenNguoiDung,
                    Email: user.Email,
                    VaiTro: user.TenVaiTro,
                    MaVaiTro: user.MaVaiTro
                }
            });
        } catch (error) {
            console.error("Lỗi mã hóa:", error);
            return res.status(500).json({ success: false, message: "Lỗi xử lý đăng nhập" });
        }
    });
});

// [POST] Đăng ký tài khoản mới
// Thêm async để xử lý mã hóa mật khẩu
router.post("/register", async (req, res) => {
    const { TenNguoiDung, NgaySinh, SoDienThoai, Email, MatKhau } = req.body;

    if (!TenNguoiDung || !SoDienThoai || !Email || !MatKhau) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập đầy đủ thông tin" });
    }

    const TenTaiKhoan = Email; 
    const MaVaiTro = 2; 

    try {
        // Mã hóa mật khẩu trước khi truy vấn DB
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(MatKhau, salt);

        const checkSql = `SELECT * FROM TAIKHOAN WHERE TenTaiKhoan = ? OR Email = ?`;
        db.query(checkSql, [TenTaiKhoan, Email], (err, results) => {
            if (err) return res.status(500).json({ success: false, message: err.message });
            
            if (results.length > 0) {
                return res.status(400).json({ success: false, message: "Email này đã được sử dụng!" });
            }

            const insertUserSql = `INSERT INTO NGUOIDUNG (TenNguoiDung, NgaySinh, SoDienThoai) VALUES (?, ?, ?)`;
            db.query(insertUserSql, [TenNguoiDung, NgaySinh, SoDienThoai], (err, userResult) => {
                if (err) return res.status(500).json({ success: false, message: "Lỗi tạo người dùng: " + err.message });
                
                const MaNguoiDung = userResult.insertId; 

                const insertAccountSql = `
                    INSERT INTO TAIKHOAN (TenTaiKhoan, MatKhau, Email, MaNguoiDung, MaVaiTro, TinhTrang) 
                    VALUES (?, ?, ?, ?, ?, 'Active')
                `;
                
                // Sử dụng hashedPassword thay cho MatKhau
                db.query(insertAccountSql, [TenTaiKhoan, hashedPassword, Email, MaNguoiDung, MaVaiTro], (err, accountResult) => {
                     if (err) return res.status(500).json({ success: false, message: "Lỗi tạo tài khoản: " + err.message });
                     
                     res.json({ success: true, message: "Đăng ký thành công!" });
                });
            });
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Lỗi mã hóa mật khẩu" });
    }
});

// [POST] Đăng xuất
router.post("/logout", (req, res) => {
    res.clearCookie("token");
    res.json({ success: true, message: "Đăng xuất thành công" });
});

// [POST] Đổi mật khẩu
router.post("/change-password", authenticateTokenAPI, (req, res) => {
    const { currentPassword, newPassword, confirmPassword } = req.body;
    const userId = req.user.id;
    
    if (!currentPassword || !newPassword || !confirmPassword) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập đầy đủ thông tin mật khẩu" });
    }
    
    if (newPassword.length < 6) {
        return res.status(400).json({ success: false, message: "Mật khẩu mới phải có ít nhất 6 ký tự" });
    }
    
    if (newPassword !== confirmPassword) {
        return res.status(400).json({ success: false, message: "Mật khẩu xác nhận không khớp" });
    }
    
    if (currentPassword === newPassword) {
        return res.status(400).json({ success: false, message: "Mật khẩu mới không được trùng với mật khẩu cũ" });
    }
    
    const getCurrentPasswordSql = `SELECT MatKhau FROM TAIKHOAN WHERE MaTaiKhoan = ?`;
    
    // Thêm async vào callback
    db.query(getCurrentPasswordSql, [userId], async (err, results) => {
        if (err) return res.status(500).json({ success: false, message: "Lỗi server: " + err.message });
        if (results.length === 0) return res.status(404).json({ success: false, message: "Không tìm thấy tài khoản" });
        
        const user = results[0];
        
        try {
            // Kiểm tra mật khẩu hiện tại bằng bcrypt
            const isMatch = await bcrypt.compare(currentPassword, user.MatKhau);
            if (!isMatch) {
                return res.status(401).json({ success: false, message: "Mật khẩu hiện tại không chính xác" });
            }
            
            // Mã hóa mật khẩu mới
            const salt = await bcrypt.genSalt(10);
            const hashedNewPassword = await bcrypt.hash(newPassword, salt);
            
            // Cập nhật mật khẩu mới đã mã hóa
            const updatePasswordSql = `UPDATE TAIKHOAN SET MatKhau = ? WHERE MaTaiKhoan = ?`;
            db.query(updatePasswordSql, [hashedNewPassword, userId], (err, updateResult) => {
                if (err) return res.status(500).json({ success: false, message: "Lỗi cập nhật mật khẩu: " + err.message });
                
                res.clearCookie("token");
                res.json({ success: true, message: "Đổi mật khẩu thành công! Vui lòng đăng nhập lại." });
            });
        } catch (error) {
            return res.status(500).json({ success: false, message: "Lỗi xử lý mật khẩu" });
        }
    });
});

module.exports = router;