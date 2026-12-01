import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import { readCollection } from "../utils/storage.js";

const getJwtSecret = () => process.env.JWT_SECRET || "w3lalit_secure_dev_jwt_secret_2026";

export const adminAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "No token provided, authorization denied",
      });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, getJwtSecret());

    let user = null;
    if (mongoose.connection.readyState === 1) {
      user = await User.findById(decoded.id);
    } else {
      const localUsers = readCollection("users");
      user = localUsers.find((u) => u._id === decoded.id || u.email?.toLowerCase() === decoded.email?.toLowerCase());
    }

    // Allow if user is admin role or matched owner email (case-insensitive)
    const isOwner = decoded.email?.toLowerCase() === "sainilalit2751@gmail.com";
    if (!user && !isOwner) {
      return res.status(401).json({ success: false, message: "User not found" });
    }

    const role = user?.role || (isOwner ? "admin" : "user");
    if (role !== "admin") {
      return res.status(403).json({ success: false, message: "Access denied: Admins only" });
    }

    req.user = user || { id: decoded.id, email: decoded.email, role: "admin" };
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: "Token is invalid or expired" });
  }
};
