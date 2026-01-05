import express from "express";
import cors from "cors";
import bodyParser from "body-parser";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { PrismaClient } from "@prisma/client";

dotenv.config();

const app = express();
const prisma = new PrismaClient();

// ================= MIDDLEWARE =================
app.use(cors());
app.use(bodyParser.json());

const upload = multer({ storage: multer.memoryStorage() });

// ================= CLOUDINARY =================
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// ================= AUTH MIDDLEWARE =================
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
};

const requireAdmin = (req, res, next) => {
  if (req.user.role !== "ADMIN") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};

// ================= ROOT =================
app.get("/", (req, res) => {
  res.send("OurSpot API is running 🚀");
});

// ================= AUTH =================
app.post("/auth/register", async (req, res) => {
  const { name, email, password, role } = req.body;

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role: role || "USER",
      },
    });

    res.json(user);
  } catch (err) {
    res.status(400).json({ error: "User already exists" });
  }
});

app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return res.status(401).json({ error: "Invalid credentials" });

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(401).json({ error: "Invalid credentials" });

  const token = jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

  res.json({ token, user });
});

// ================= USERS =================
app.get("/users", authenticate, requireAdmin, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      include: { businesses: true },
    });
    res.json(users);
  } catch {
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

// Promote user to ADMIN (ADMIN only)
app.put(
  "/admin/users/:id/promote",
  authenticate,
  requireAdmin,
  async (req, res) => {
    try {
      const user = await prisma.user.update({
        where: { id: req.params.id },
        data: { role: "ADMIN" },
      });

      res.json({
        message: "User promoted to ADMIN",
        user,
      });
    } catch (err) {
      res.status(500).json({ error: "Failed to promote user" });
    }
  }
);

// Promote user to ADMIN (ADMIN only)
app.put(
  "/admin/users/:id/promote",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;

    const user = await prisma.user.update({
      where: { id },
      data: { role: "ADMIN" },
    });

    res.json({
      message: "User promoted to ADMIN",
      user,
    });
  }
);


// ================= CATEGORIES =================
app.get("/categories", async (req, res) => {
  const categories = await prisma.category.findMany({
    include: { businesses: true },
  });
  res.json(categories);
});

app.post("/categories", authenticate, requireAdmin, async (req, res) => {
  const { name } = req.body;
  const category = await prisma.category.create({ data: { name } });
  res.json(category);
});

// ================= BUSINESSES =================
app.get("/businesses", async (req, res) => {
  const businesses = await prisma.business.findMany({
    include: { user: true, category: true, listings: true },
  });
  res.json(businesses);
});

app.post("/businesses", authenticate, async (req, res) => {
  const {
    name,
    description,
    phone,
    email,
    location,
    categoryId,
  } = req.body;

  const business = await prisma.business.create({
    data: {
      name,
      description,
      phone,
      email,
      location,
      categoryId,
      userId: req.user.id,
    },
  });

  res.json(business);
});

// Admin approve business
app.put(
  "/admin/businesses/:id/approve",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const business = await prisma.business.update({
      where: { id: req.params.id },
      data: { isApproved: true },
    });

    res.json({ message: "Business approved", business });
  }
);

// ================= LISTINGS =================
app.get("/listings", async (req, res) => {
  const listings = await prisma.listing.findMany({
    include: { business: true },
  });
  res.json(listings);
});

app.post("/listings", authenticate, async (req, res) => {
  const { title, description, price, businessId } = req.body;

  const listing = await prisma.listing.create({
    data: { title, description, price, businessId },
  });

  res.json(listing);
});

// ================= IMAGE UPLOADS =================
app.post(
  "/businesses/:id/logo",
  authenticate,
  upload.single("image"),
  async (req, res) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "business_logos" },
      async (error, result) => {
        if (error) {
          return res.status(500).json({ error });
        }

        const business = await prisma.business.update({
          where: { id: req.params.id },
          data: { logoUrl: result.secure_url },
        });

        res.json(business);
      }
    );

    stream.end(req.file.buffer);
  }
);

app.post(
  "/listings/:id/image",
  authenticate,
  upload.single("image"),
  async (req, res) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "listing_images" },
      async (error, result) => {
        if (error) {
          return res.status(500).json({ error });
        }

        const listing = await prisma.listing.update({
          where: { id: req.params.id },
          data: { imageUrl: result.secure_url },
        });

        res.json(listing);
      }
    );

    stream.end(req.file.buffer);
  }
);

// ================= SEARCH =================
app.get("/search/businesses", async (req, res) => {
  const { q } = req.query;

  const businesses = await prisma.business.findMany({
    where: {
      isApproved: true,
      OR: [
        { name: { contains: q || "", mode: "insensitive" } },
        { description: { contains: q || "", mode: "insensitive" } },
        { location: { contains: q || "", mode: "insensitive" } },
      ],
    },
    include: { category: true },
  });

  res.json(businesses);
});

app.get("/search/listings", async (req, res) => {
  const { q } = req.query;

  const listings = await prisma.listing.findMany({
    where: {
      OR: [
        { title: { contains: q || "", mode: "insensitive" } },
        { description: { contains: q || "", mode: "insensitive" } },
      ],
    },
    include: { business: true },
  });

  res.json(listings);
});

// ================= ADMIN-ONLY ROUTES =================

// View all users (ADMIN only)
app.get("/admin/users", authenticate, requireAdmin, async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      include: { businesses: true },
    });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch users" });
  }
});

// Delete a user (ADMIN only)
app.delete("/admin/users/:id", authenticate, requireAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    await prisma.user.delete({ where: { id } });
    res.json({ message: "User deleted" });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete user" });
  }
});

// Create category (ADMIN only)
app.post("/admin/categories", authenticate, requireAdmin, async (req, res) => {
  const { name } = req.body;
  try {
    const category = await prisma.category.create({ data: { name } });
    res.json(category);
  } catch (err) {
    res.status(500).json({ error: "Failed to create category" });
  }
});

// Approve a business (ADMIN only)
app.put(
  "/admin/businesses/:id/approve",
  authenticate,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    try {
      const business = await prisma.business.update({
        where: { id },
        data: { isApproved: true },
      });
      res.json({ message: "Business approved", business });
    } catch (err) {
      res.status(500).json({ error: "Approval failed" });
    }
  }
);

// ================= SERVER =================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ OurSpot API running at http://localhost:${PORT}`);
});
