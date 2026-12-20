-- ============================================================================
-- DCS Better Camera - Hooks Helper
-- Resolves exact runtime iCommandView* numeric IDs and default camera key hashes
-- ============================================================================

local lfs = require('lfs')

local function jsonStr(s)
    s = tostring(s or ''):gsub('\\', '\\\\'):gsub('"', '\\"')
    return '"' .. s .. '"'
end

local function writeCameraKeysFile(actions, dir)
    local sourcePaths = {
        lfs.currentdir() .. 'Config\\Input\\Aircrafts\\Default\\keyboard\\default.lua',
        lfs.currentdir() .. 'Config\\Input\\Aircrafts\\common_keyboard_binding.lua',
    }

    -- Categories / command name patterns to leave intact (F1-F12 mode switches & HUD overlays)
    local skipNames = {
        iCommandViewCockpit = true,
        iCommandViewAir = true,
        iCommandViewMe = true,
        iCommandViewTower = true,
        iCommandViewTowerJump = true,
        iCommandViewRear = true,
        iCommandViewChase = true,
        iCommandViewChaseArcade = true,
        iCommandViewFight = true,
        iCommandViewFightGround = true,
        iCommandViewWeapons = true,
        iCommandViewWeaponAndTarget = true,
        iCommandViewGround = true,
        iCommandViewJFO = true,
        iCommandViewNavy = true,
        iCommandViewLndgOfficer = true,
        iCommandViewAWACS = true,
        iCommandViewAWACSJump = true,
        iCommandViewFree = true,
        iCommandViewFreeJump = true,
        iCommandViewStatic = true,
        iCommandViewMirage = true,
        iCommandViewBriefing = true,
        iCommandViewInfoControlPanelOnOff = true,
        iCommandViewCoordinatesInLinearUnits = true,
        iCommandViewHUDOnlyOnOff = true,
        iCommandViewBookmarksMenu = true,
        iCommandViewBookmarksEditor = true,
        iCommandViewPieMenu = true,
    }

    local entries = {}
    local seen = {}

    for _, defPath in ipairs(sourcePaths) do
        local fIn = io.open(defPath, 'r')
        if fIn then
            local content = fIn:read('*a')
            fIn:close()

            for line in content:gmatch('[^\r\n]+') do
                if line:find('iCommandView') and line:find('combos') and not line:match('^%s*%-%-') then
                    local _, nameStr = line:match("name%s*=%s*_%((['\"])(.-)%1%)")
                    local downName = line:match('down%s*=%s*(iCommand[%w_]+)')
                    local pressedName = line:match('pressed%s*=%s*(iCommand[%w_]+)')
                    local upName = line:match('up%s*=%s*(iCommand[%w_]+)')

                    local primary = downName or pressedName
                    if primary and not skipNames[primary] and nameStr then
                        local downId = downName and actions[downName] or 'nil'
                        local pressedId = pressedName and actions[pressedName] or 'nil'
                        local upId = upName and actions[upName] or 'nil'

                        if (not downName or type(downId) == 'number')
                            and (not pressedName or type(pressedId) == 'number')
                            and (not upName or type(upId) == 'number') then

                            local hash = string.format(
                                'd%sp%su%scdnilvdnilvpnilvunil',
                                tostring(downId),
                                tostring(pressedId),
                                tostring(upId)
                            )

                            local combosBody = line:match('combos%s*=%s*{(.-)}%s*,') or line
                            for keyName, refTail in combosBody:gmatch("key%s*=%s*['\"]([^'\"]+)['\"](.-)}") do
                                local refs = {}
                                local refBlock = refTail and refTail:match('reformers%s*=%s*{(.-)}')
                                if refBlock then
                                    for r in refBlock:gmatch("['\"]([^'\"]+)['\"]") do
                                        refs[#refs + 1] = jsonStr(r)
                                    end
                                end
                                local refListStr = table.concat(refs, ',')
                                local dedupeKey = hash .. '|' .. keyName .. '|' .. refListStr
                                if not seen[dedupeKey] then
                                    seen[dedupeKey] = true
                                    entries[#entries + 1] = string.format(
                                        '  {"hash":%s,"name":%s,"key":%s,"reformers":[%s]}',
                                        jsonStr(hash),
                                        jsonStr(nameStr),
                                        jsonStr(keyName),
                                        refListStr
                                    )
                                end
                            end
                        end
                    end
                end
            end
        end
    end

    if #entries > 0 then
        local out = io.open(dir .. 'camera_view_keys.json', 'w')
        if out then
            out:write('[\n' .. table.concat(entries, ',\n') .. '\n]\n')
            out:close()
        end
    end
end

local function writeMouseCameraKeysFile(actions, dir)
    local mousePath = lfs.currentdir() .. 'Config\\Input\\Aircrafts\\Default\\mouse\\default.lua'
    local fIn = io.open(mousePath, 'r')
    if not fIn then return end
    local content = fIn:read('*a')
    fIn:close()

    local allowedMouse = {
        iCommandViewTransposeModeOn = true,
        iCommand_ExplorationStart = true,
        iCommandPlaneViewHorizontal = true,
        iCommandPlaneViewVertical = true,
        iCommandPlaneZoomView = true,
    }

    local entries = {}
    for line in content:gmatch('[^\r\n]+') do
        if line:find('combos') and not line:match('^%s*%-%-') then
            local _, nameStr = line:match("name%s*=%s*_%((['\"])(.-)%1%)")
            local downName = line:match('down%s*=%s*(iCommand[%w_]+)')
            local upName = line:match('up%s*=%s*(iCommand[%w_]+)')
            local actionName = line:match('action%s*=%s*(iCommand[%w_]+)')
            local keyName = line:match("key%s*=%s*['\"]([^'\"]+)['\"]")

            if keyName and nameStr then
                if actionName and allowedMouse[actionName] and type(actions[actionName]) == 'number' then
                    local hash = string.format('a%dcdnil', actions[actionName])
                    entries[#entries + 1] = string.format(
                        '  {"section":"axisDiffs","hash":%s,"name":%s,"key":%s,"reformers":[]}',
                        jsonStr(hash),
                        jsonStr(nameStr),
                        jsonStr(keyName)
                    )
                elseif downName and allowedMouse[downName] and type(actions[downName]) == 'number' then
                    local upId = upName and actions[upName] or 'nil'
                    if not upName or type(upId) == 'number' then
                        local hash = string.format('d%dpnilu%scdnilvdnilvpnilvunil', actions[downName], tostring(upId))
                        entries[#entries + 1] = string.format(
                            '  {"section":"keyDiffs","hash":%s,"name":%s,"key":%s,"reformers":[]}',
                            jsonStr(hash),
                            jsonStr(nameStr),
                            jsonStr(keyName)
                        )
                    end
                end
            end
        end
    end

    if #entries > 0 then
        local out = io.open(dir .. 'camera_mouse_keys.json', 'w')
        if out then
            out:write('[\n' .. table.concat(entries, ',\n') .. '\n]\n')
            out:close()
        end
    end
end

local function writeCommandsFile()
    local ok, Input = pcall(require, 'Input')
    if not ok or not Input or not Input.getEnvTable then
        return
    end

    local envTable = Input.getEnvTable()
    local actions = envTable and envTable.Actions or nil
    if not actions then
        return
    end

    local keys = {
        'iCommandViewCockpit',
        'iCommandViewExternal',
        'iCommandViewRear',
        'iCommandViewFree',
        'iCommandViewObject',
        'iCommandViewTower',
        'iCommandViewFight',
        'iCommandViewWeapons',
        'iCommandViewGround',
        'iCommandViewNavy',
        'iCommandViewAWACS',
        'iCommandViewStatic',
        'iCommandViewHorizontalAbs',
        'iCommandViewVerticalAbs',
        'iCommandViewRollAbs',
        'iCommandViewHorTransAbs',
        'iCommandViewVertTransAbs',
        'iCommandViewLongitudeTransAbs',
        'iCommandViewZoomAbs',
        'iCommandViewCenter',
        'iCommandViewCameraCenter',
        'iCommandViewPitCameraMoveUp',
        'iCommandViewPitCameraMoveDown',
        'iCommandViewPitCameraMoveLeft',
        'iCommandViewPitCameraMoveRight',
        'iCommandViewPitCameraMoveForward',
        'iCommandViewPitCameraMoveBack',
        'iCommandViewPitCameraMoveStop',
        'iCommandViewPitCameraMoveCenter',
        'iCommandViewExternalZoomIn',
        'iCommandViewExternalZoomInStop',
        'iCommandViewExternalZoomOut',
        'iCommandViewExternalZoomOutStop',
        'iCommandViewExternalZoomDefault',
        'iCommandViewBookmarksMenu',
        'iCommandInfoOnOff',
    }

    local dir = lfs.writedir() .. 'Scripts\\DCSBetterCamera\\'
    pcall(lfs.mkdir, lfs.writedir() .. 'Scripts\\')
    pcall(lfs.mkdir, dir)

    local outPath = dir .. 'commands.lua'
    local f = io.open(outPath, 'w')
    if not f then
        return
    end

    f:write('-- Auto-generated by DCSBetterCameraHook.lua\nreturn {\n')
    for _, k in ipairs(keys) do
        local v = actions[k]
        if type(v) == 'number' then
            f:write(string.format('  %s = %d,\n', k, v))
        end
    end
    f:write('}\n')
    f:close()

    pcall(writeCameraKeysFile, actions, dir)
    pcall(writeMouseCameraKeysFile, actions, dir)

    if log and log.write then
        log.write('DCSBetterCameraHook', log.INFO, 'Exported iCommandView IDs to ' .. outPath)
    end
end

local callbacks = {}
function callbacks.onSimulationStart()
    pcall(writeCommandsFile)
end

pcall(writeCommandsFile)
if DCS and DCS.setUserCallbacks then
    DCS.setUserCallbacks(callbacks)
end
