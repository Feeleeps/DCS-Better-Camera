use crate::defaults::action_label;
use crate::types::{
    BindingConflict, BindingTargetRef, CameraPreset, ClashTargetKind, InputBinding, KeybindMap,
    ModifierKey,
};
use std::collections::BTreeMap;

pub fn sort_modifiers(mods: &[ModifierKey]) -> Vec<ModifierKey> {
    let mut out: Vec<ModifierKey> = mods.to_vec();
    out.sort();
    out.dedup();
    out
}

pub fn modifiers_equal(a: &[ModifierKey], b: &[ModifierKey]) -> bool {
    sort_modifiers(a) == sort_modifiers(b)
}

pub fn format_modifiers_prefix(mods: &[ModifierKey]) -> String {
    sort_modifiers(mods)
        .into_iter()
        .map(|m| match m {
            ModifierKey::Ctrl => "Ctrl",
            ModifierKey::Alt => "Alt",
            ModifierKey::Shift => "Shift",
        })
        .collect::<Vec<_>>()
        .join("+")
}

pub fn binding_signature(binding: Option<&InputBinding>) -> Option<String> {
    let b = binding?;
    match b {
        InputBinding::Keyboard {
            vk_code, modifiers, ..
        } => {
            let mods = sort_modifiers(modifiers)
                .into_iter()
                .map(|m| match m {
                    ModifierKey::Ctrl => "ctrl",
                    ModifierKey::Alt => "alt",
                    ModifierKey::Shift => "shift",
                })
                .collect::<Vec<_>>()
                .join(",");
            Some(format!("kb:{vk_code}:{mods}"))
        }
        InputBinding::Mouse {
            button, modifiers, ..
        } => {
            let mods = sort_modifiers(modifiers)
                .into_iter()
                .map(|m| match m {
                    ModifierKey::Ctrl => "ctrl",
                    ModifierKey::Alt => "alt",
                    ModifierKey::Shift => "shift",
                })
                .collect::<Vec<_>>()
                .join(",");
            Some(format!("mouse:{}:{mods}", button.as_str()))
        }
        InputBinding::Joystick {
            joy_id,
            control,
            index,
            ..
        } => Some(format!("joy:{joy_id}:{}:{index}", control.as_str())),
    }
}

pub fn bindings_equal(a: Option<&InputBinding>, b: Option<&InputBinding>) -> bool {
    match (a, b) {
        (Some(_), Some(_)) => binding_signature(a) == binding_signature(b),
        _ => false,
    }
}

pub fn find_binding_conflicts(
    keybinds: &KeybindMap,
    presets: &[CameraPreset],
) -> Vec<BindingConflict> {
    let mut buckets: BTreeMap<String, (String, Vec<BindingTargetRef>)> = BTreeMap::new();

    for (action, bindings) in keybinds {
        for binding in bindings {
            let Some(sig) = binding_signature(Some(binding)) else {
                continue;
            };
            let display = match binding {
                InputBinding::Keyboard { display, .. }
                | InputBinding::Mouse { display, .. }
                | InputBinding::Joystick { display, .. } => display.clone(),
            };
            let entry = buckets
                .entry(sig)
                .or_insert_with(|| (display, Vec::new()));
            let target_id = action.as_str().to_string();
            if !entry
                .1
                .iter()
                .any(|t| t.kind == ClashTargetKind::Action && t.id == target_id)
            {
                entry.1.push(BindingTargetRef {
                    id: target_id,
                    label: action_label(*action).to_string(),
                    kind: ClashTargetKind::Action,
                });
            }
        }
    }

    for preset in presets {
        for binding in preset.all_bindings() {
            let Some(sig) = binding_signature(Some(binding)) else {
                continue;
            };
            let display = match binding {
                InputBinding::Keyboard { display, .. }
                | InputBinding::Mouse { display, .. }
                | InputBinding::Joystick { display, .. } => display.clone(),
            };
            let entry = buckets
                .entry(sig)
                .or_insert_with(|| (display, Vec::new()));
            if !entry
                .1
                .iter()
                .any(|t| t.kind == ClashTargetKind::Preset && t.id == preset.id)
            {
                entry.1.push(BindingTargetRef {
                    id: preset.id.clone(),
                    label: format!("Preset: {}", preset.name),
                    kind: ClashTargetKind::Preset,
                });
            }
        }
    }

    buckets
        .into_values()
        .filter_map(|(binding_display, targets)| {
            if targets.len() > 1 && targets.iter().any(|t| t.kind == ClashTargetKind::Action) {
                Some(BindingConflict {
                    binding_display,
                    targets,
                })
            } else {
                None
            }
        })
        .collect()
}


#[cfg(test)]
mod tests {
    use super::*;
    use crate::defaults::{create_starter_presets, default_keybinds};
    use crate::types::JoystickControl;

    #[test]
    fn conflicts_and_binding_equality() {
        assert!(modifiers_equal(
            &[ModifierKey::Shift, ModifierKey::Alt],
            &[ModifierKey::Alt, ModifierKey::Shift]
        ));
        let joy = InputBinding::Joystick {
            joy_id: 0,
            device_name: "Orion2".to_string(),
            control: JoystickControl::Button,
            index: 4,
            display: "Orion2 Btn 4".to_string(),
        };
        assert!(bindings_equal(Some(&joy), Some(&joy)));

        let mut presets = create_starter_presets();
        let kb = default_keybinds()
            .get(&crate::types::ManipulationAction::MoveForward)
            .unwrap()
            .first()
            .cloned();
        presets[0].binding = kb.clone();
        let conflicts = find_binding_conflicts(&default_keybinds(), &presets);
        assert_eq!(conflicts.len(), 1);

        // Multiple presets sharing a binding is intentional cycling (no conflict)
        let shared = Some(InputBinding::Keyboard {
            vk_code: 0x69,
            modifiers: vec![],
            display: "Num 9".to_string(),
        });
        let mut presets2 = create_starter_presets();
        presets2[0].binding = shared.clone();
        presets2[1].extra_bindings = shared.into_iter().collect();
        assert!(find_binding_conflicts(&default_keybinds(), &presets2).is_empty());
    }
}
