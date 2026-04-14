const SOSAlert = require("../model/SOSAlert")
const User = require("../model/User")
const BloodBank = require("../model/BloodBank")
const Match = require("../model/Match")
const PatientRequest = require("../model/PatientRequest")

// CREATE SOS — alerts blood banks only (not donors)
const createSOS = async (req, res, next) => {
  try {
    const { lng, lat, unitsNeeded = 1, bloodType } = req.body

    if (!lng || !lat) return res.status(400).json({ message: "Location required" })

    // Use patient's blood type from profile if not provided
    const patient = await User.findById(req.user.id).select("bloodType")
    const effectiveBloodType = bloodType || patient?.bloodType

    const sos = await SOSAlert.create({
      patient: req.user.id,
      location: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
      bloodType: effectiveBloodType,
      unitsNeeded: parseInt(unitsNeeded) || 1,
    })

    // Find nearby blood banks within 10km
    const nearbyBloodBankUsers = await User.find({
      role: "bloodbank",
      location: {
        $near: {
          $geometry: { type: "Point", coordinates: [parseFloat(lng), parseFloat(lat)] },
          $maxDistance: 10000,
        },
      },
    }).select("_id")

    // Also query BloodBank collection for name/address details
    const bloodBankDetails = await BloodBank.find({
      user: { $in: nearbyBloodBankUsers.map(u => u._id) },
    }).populate("user", "firstname surname location")

    const io = req.app.get("io")

    // Notify each blood bank via socket (NOT donors)
    nearbyBloodBankUsers.forEach(bbUser => {
      io?.to(bbUser._id.toString()).emit("newSOS", {
        sos,
        bloodType: effectiveBloodType,
        unitsNeeded,
        patientId: req.user.id,
      })
    })

    res.status(201).json({
      message: `SOS sent to ${nearbyBloodBankUsers.length} nearby blood bank(s)`,
      sos,
      nearbyBloodBanks: bloodBankDetails.map(bb => ({
        id: bb._id,
        userId: bb.user?._id,
        name: bb.name,
        phone: bb.phone,
        location: bb.user?.location,
      })),
      nearbyCount: nearbyBloodBankUsers.length,
    })
  } catch (err) {
    next(err)
  }
}

// BLOOD BANK ACCEPTS SOS — creates a match and returns match details
const acceptSOS = async (req, res, next) => {
  try {
    const { sosId } = req.body

    if (req.user.role !== "bloodbank") {
      return res.status(403).json({ message: "Only blood banks can accept SOS alerts" })
    }

    const sos = await SOSAlert.findById(sosId)
    if (!sos) return res.status(404).json({ message: "SOS not found" })
    if (sos.status !== "active") return res.status(400).json({ message: "SOS already resolved" })

    // Create an emergency PatientRequest for this SOS
    const emergencyRequest = await PatientRequest.create({
      patient: sos.patient,
      requiredBloodType: sos.bloodType || "O+",
      unitsNeeded: sos.unitsNeeded || 1,
      location: sos.location,
      status: "matched",
      acceptedBy: req.user.id,
      isEmergency: true,
    })

    // Create a bloodbank match
    const match = await Match.create({
      request: emergencyRequest._id,
      participants: [sos.patient, req.user.id],
      type: "bloodbank",
      status: "active",
    })

    // Mark SOS as resolved
    sos.status = "resolved"
    sos.acceptedBy = req.user.id
    sos.matchId = match._id
    await sos.save()

    // Notify patient via socket
    const io = req.app.get("io")
    io?.to(sos.patient.toString()).emit("sosAccepted", {
      matchId: match._id,
      bloodBankUserId: req.user.id,
      message: "A blood bank has accepted your SOS!",
    })

    res.json({
      message: "SOS accepted",
      matchId: match._id,
      requestId: emergencyRequest._id,
    })
  } catch (err) {
    next(err)
  }
}

const resolveSOS = async (req, res, next) => {
  try {
    const sos = await SOSAlert.findOneAndUpdate(
      { _id: req.params.id, patient: req.user.id },
      { status: "resolved" },
      { new: true }
    )
    if (!sos) return res.status(404).json({ message: "SOS not found" })
    res.json({ message: "SOS resolved" })
  } catch (err) {
    next(err)
  }
}

// GET MY SOS HISTORY (patient)
const getMySOS = async (req, res, next) => {
  try {
    const alerts = await SOSAlert.find({ patient: req.user.id })
      .sort({ createdAt: -1 })
      .populate("acceptedBy", "firstname surname")
    res.json(alerts)
  } catch (err) {
    next(err)
  }
}

// GET ACTIVE SOS MATCH for patient (so they can view the blood bank page)
const getSOSMatch = async (req, res, next) => {
  try {
    const { matchId } = req.params
    const match = await Match.findById(matchId)
      .populate("request")
      .populate("participants", "firstname surname role location phone")
    if (!match) return res.status(404).json({ message: "Match not found" })
    if (!match.participants.some(p => p._id.toString() === req.user.id))
      return res.status(403).json({ message: "Unauthorized" })

    // Get blood bank details
    const bbUser = match.participants.find(p => p.role === "bloodbank")
    let bloodBankDetails = null
    if (bbUser) {
      bloodBankDetails = await BloodBank.findOne({ user: bbUser._id })
    }

    res.json({ match, bloodBank: bloodBankDetails })
  } catch (err) {
    next(err)
  }
}

module.exports = { createSOS, acceptSOS, resolveSOS, getMySOS, getSOSMatch }
