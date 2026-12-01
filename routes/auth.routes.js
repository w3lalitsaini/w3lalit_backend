import express from "express";
import { register, login, getMe, changePassword } from "../controllers/auth.controller.js";
import { adminAuth } from "../middleware/adminAuth.js";

const AuthRouter = express.Router();

AuthRouter.post("/register", register);
AuthRouter.post("/login", login);
AuthRouter.get("/me", adminAuth, getMe);
AuthRouter.post("/change-password", adminAuth, changePassword);

export default AuthRouter;
