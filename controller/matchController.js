const Match = require('../model/Match')
const PatientRequest = require('../model/PatientRequest')
const getMyMatches = async (req, res, next) => {
  try {
    const matches = await Match.find({
      participants: req.user.id
    })
      .populate("request")
      .sort({ createdAt: -1 })

    res.json(matches)
  } catch (err) {
    next(err)
  }
}

const cancelMatch = async (req, res, next) => {
  try {
    const match = await Match.findById(req.params.id)

    if (!match)
      return res.status(404).json({ message: "Match not found" })

    if (!match.participants.some(p => p.toString() === req.user.id))
      return res.status(403).json({ message: "Unauthorized" })

    if (match.status !== "active")
      return res.status(400).json({ message: "Match already closed" })

    match.status = "cancelled"
    await match.save()

    await PatientRequest.findByIdAndUpdate(match.request, {
      status: "pending",
      acceptedBy: null
    })

    res.json({ message: "Match cancelled successfully" })

  } catch (err) {
    next(err)
  }
}

module.exports = {getMyMatches, cancelMatch}