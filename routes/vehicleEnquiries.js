import express from "express";
import nodemailer from "nodemailer";
import prisma from "../prisma.js";
import { basicAuth, requireAdmin } from "../middleware/basicAuth.js";

const router = express.Router();

const ALLOWED_VEHICLES = ["Sedan", "SUV", "Innova", "Tempo Traveller"];
const ALLOWED_TRIP_TYPES = ["One-way", "Round trip", "Multi-city"];

// GET /api/vehicle-enquiries (Admin only)
router.get("/", basicAuth, requireAdmin, async (req, res) => {
  try {
    const enquiries = await prisma.vehicleEnquiry.findMany({
      orderBy: { createdAt: "desc" },
    });
    res.status(200).json(enquiries);
  } catch (err) {
    console.error("Error fetching vehicle enquiries:", err);
    res.status(500).json({ error: "Failed to fetch vehicle enquiries" });
  }
});

// POST /api/vehicle-enquiries (Public lead submission)
router.post("/", async (req, res) => {
  const {
    name,
    mobile,
    pickupCity,
    destination,
    travelDate,
    passengers,
    vehiclePreference,
    tripType,
    gclid,
    utmSource,
    utmMedium,
    utmCampaign,
    utmTerm,
    utmContent,
    landingUrl,
  } = req.body || {};

  // 1. Validate Name
  if (!name || typeof name !== "string" || name.trim().length < 2) {
    return res.status(400).json({
      error: "Please enter your name (at least 2 characters).",
    });
  }
  const trimmedName = name.trim().slice(0, 100);

  // 2. Validate Mobile Number (10-15 digits)
  if (!mobile || typeof mobile !== "string") {
    return res.status(400).json({
      error: "Please provide a valid mobile number.",
    });
  }
  const trimmedMobile = mobile.trim();
  const digitsOnly = trimmedMobile.replace(/[^0-9]/g, "");
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return res.status(400).json({
      error: "Please provide a valid 10-digit mobile number.",
    });
  }

  // 3. Validate Pickup City & Destination
  if (!pickupCity || typeof pickupCity !== "string" || pickupCity.trim().length < 2) {
    return res.status(400).json({
      error: "Please enter your pickup city.",
    });
  }
  if (!destination || typeof destination !== "string" || destination.trim().length < 2) {
    return res.status(400).json({
      error: "Please enter your destination.",
    });
  }

  const normalizedVehicle = ALLOWED_VEHICLES.includes(vehiclePreference)
    ? vehiclePreference
    : "Sedan";
  const normalizedTripType = ALLOWED_TRIP_TYPES.includes(tripType)
    ? tripType
    : "Round trip";

  try {
    // 4. Save Lead to MongoDB
    const saved = await prisma.vehicleEnquiry.create({
      data: {
        name: trimmedName,
        mobile: trimmedMobile,
        pickupCity: pickupCity.trim().slice(0, 150),
        destination: destination.trim().slice(0, 200),
        travelDate: travelDate ? String(travelDate).trim().slice(0, 50) : null,
        passengers: passengers ? String(passengers).trim().slice(0, 30) : null,
        vehiclePreference: normalizedVehicle,
        tripType: normalizedTripType,
        gclid: gclid ? String(gclid).trim().slice(0, 250) : null,
        utmSource: utmSource ? String(utmSource).trim().slice(0, 150) : null,
        utmMedium: utmMedium ? String(utmMedium).trim().slice(0, 150) : null,
        utmCampaign: utmCampaign ? String(utmCampaign).trim().slice(0, 150) : null,
        utmTerm: utmTerm ? String(utmTerm).trim().slice(0, 150) : null,
        utmContent: utmContent ? String(utmContent).trim().slice(0, 150) : null,
        landingUrl: landingUrl ? String(landingUrl).trim().slice(0, 500) : null,
      },
    });

    // 5. Send Email Notification via Nodemailer
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport({
          service: "gmail",
          auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          },
        });

        await transporter.sendMail({
          from: process.env.SMTP_USER,
          to: "betterpackingindia@gmail.com, betterbackpackingindia@gmail.com",
          subject: `New Vehicle Quote Request: ${normalizedVehicle} (${pickupCity.trim()} → ${destination.trim()})`,
          html: `
            <h3>New North India Vehicle Quote Request</h3>
            <p><strong>Name:</strong> ${trimmedName}</p>
            <p><strong>Mobile:</strong> <a href="tel:${trimmedMobile}">${trimmedMobile}</a></p>
            <p><strong>Pickup City:</strong> ${pickupCity.trim()}</p>
            <p><strong>Destination:</strong> ${destination.trim()}</p>
            <p><strong>Travel Date:</strong> ${travelDate || "Not specified"}</p>
            <p><strong>Passengers:</strong> ${passengers || "Not specified"}</p>
            <p><strong>Vehicle Preference:</strong> ${normalizedVehicle}</p>
            <p><strong>Trip Type:</strong> ${normalizedTripType}</p>
            ${
              gclid || utmSource || utmCampaign
                ? `<hr/><p style="font-size:12px;color:#555;"><strong>Attribution:</strong> GCLID=${gclid || "-"} | Source=${utmSource || "-"} | Medium=${utmMedium || "-"} | Campaign=${utmCampaign || "-"}</p>`
                : ""
            }
            <p style="color:#888;font-size:12px;">Lead ID: ${saved.id} • Submitted at: ${new Date().toLocaleString()}</p>
          `,
        });
      } catch (mailErr) {
        console.warn("Vehicle enquiry email failed (saved to DB):", mailErr.message);
      }
    }

    // TODO: Optional WhatsApp Business API / CRM webhook forwarding
    // if (process.env.CRM_WEBHOOK_URL) { await fetch(process.env.CRM_WEBHOOK_URL, ...); }

    return res.status(201).json({
      message: "Thank you! Your vehicle quote request has been received. Our team will contact you shortly.",
      id: saved.id,
    });
  } catch (err) {
    console.error("Database error saving vehicle enquiry:", err);
    return res.status(500).json({
      error: "Failed to submit enquiry. Please try again or contact us on WhatsApp.",
    });
  }
});

// DELETE /api/vehicle-enquiries/:id (Admin only)
router.delete("/:id", basicAuth, requireAdmin, async (req, res) => {
  try {
    await prisma.vehicleEnquiry.delete({ where: { id: req.params.id } });
    res.json({ message: "Vehicle enquiry deleted", id: req.params.id });
  } catch (err) {
    console.error("Error deleting vehicle enquiry:", err);
    res.status(500).json({ error: "Failed to delete vehicle enquiry" });
  }
});

export default router;
