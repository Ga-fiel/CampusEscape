// One visual/accessible message lane; floor and minimap telegraphs are independent.
export function combatMessage({ danger='', notice='', thought='', banter='' }) {
  if (danger) return { kind:'danger', text:danger };
  if (notice) return { kind:'feedback', text:notice };
  if (thought) return { kind:'thought', text:thought };
  if (banter) return { kind:'banter', text:banter };
  return { kind:'', text:'' };
}

export function updateMessageLane(node, message, remaining=Infinity) {
  if (node.textContent !== message.text) node.textContent = message.text;
  if (node._examTone !== message.kind) {
    node.setAttribute('data-tone', message.kind);
    node._examTone = message.kind;
  }
  // Don't fade an active warning. Fade notes over the last half second of their life.
  node.style.opacity = message.kind === 'danger' ? '1' : String(Math.min(1, Math.max(0, remaining*2)));
}

export function ammoLabel(ammo, reloadTime) {
  return ammo == null ? '' : ammo+' / ∞ · '+(reloadTime>0 ? '换弹中' : 'R 换弹');
}

export function isEngagedElite(enemy, player, visible, recentHit=false) {
  if (!enemy || enemy.kind!=='backwall' || enemy.hp<=0 || enemy.spawnProtected) return false;
  if (recentHit || player.aimTarget?.id===enemy.id) return true;
  const skill=enemy.eliteSkill?.phase;
  if (skill==='telegraph'||skill==='impact') return true;
  return visible && Math.hypot(player.x-enemy.x, player.z-enemy.z)<=5.0;
}
