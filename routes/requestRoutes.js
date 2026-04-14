const express = require('express')
const router = express.Router()
const verifyJWT = require('../middleware/authMiddleware')
const requestController = require('../controller/requestController')

const verifyRole = (roles) => {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.sendStatus(403)
        }
        next()
    }
}

// Patient routes
router.post('/', verifyJWT, verifyRole(['patient']), requestController.createRequest)
router.get('/mine', verifyJWT, verifyRole(['patient']), requestController.getMyRequests)
router.patch('/cancel/:id', verifyJWT, verifyRole(['patient']), requestController.cancelRequest)

// Bloodbank routes
router.get('/nearby', verifyJWT, verifyRole(['bloodbank']), requestController.getNearbyRequests)
/* router.patch('/status/:id', verifyJWT, verifyRole(['bloodbank']), requestController.updateRequestStatus) */

module.exports = router