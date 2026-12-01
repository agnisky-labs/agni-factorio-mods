local constants = require("__emergency-drone-kit__.constants")

data:extend({
    {
        type = "bool-setting",
        name = constants.setting_no_fuel,
        setting_type = "startup",
        default_value = false,
    },
    {
        type = "bool-setting",
        name = constants.setting_craftable,
        setting_type = "startup",
        default_value = false,
    },
})
