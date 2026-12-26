const CompanySettings = require('../models/CompanySettings');

const getSettings = async (req, res) => {
  try {
    let settings = await CompanySettings.findOne({ userId: req.user._id });
    if (!settings) {
      settings = await CompanySettings.create({ userId: req.user._id });
    }
    res.status(200).json(settings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const updateSettings = async (req, res) => {
  try {
    const settings = await CompanySettings.findOneAndUpdate(
      { userId: req.user._id },
      { ...req.body, userId: req.user._id },
      { returnDocument: 'after', upsert: true, runValidators: true }
    );
    res.status(200).json(settings);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

module.exports = { getSettings, updateSettings };