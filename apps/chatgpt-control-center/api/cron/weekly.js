'use strict';
const { runCron } = require('../../lib/server');
module.exports = async function handler(req, res) { return runCron(req, res, 'weekly'); };