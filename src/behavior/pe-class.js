import { setTeacherWalking } from '../actors/npc.js';

const FRIEND_SPOT = { x: 60.8, z: 51.7, yaw: -Math.PI / 4 };
const GROUPS = [
  [61.0, 7.5, 2], [73.0, 11.5, 3], [93.5, 6.0, 3],
  [102.0, 15.5, 3], [58.5, 23.5, 3], [81.0, 19.0, 4],
  [101.5, 35.5, 4], [68.0, 40.0, 3], [88.5, 47.5, 4],
];
const PATROL = [[103.5, 6.0], [103.5, 11.0], [97.5, 6.0]];
const COLA = 'cola';
const BLANK_SLIP = 'leave-slip-blank';
const SIGNED_SLIP = 'leave-slip';
const SIGN_FADE = '好了，出门的时候自然点，别自己先露怯。';
const STAGES = new Set([
  'intro', 'offer', 'cola', 'routes', 'return', 'sign', 'wall', 'wall-details',
  'office-failed', 'wall-or-hole', 'wall-answer', 'hole-answer', 'keep-slip',
]);

function studentSpots() {
  return GROUPS.flatMap(([cx, cz, size], group) => Array.from({ length: size }, (_, index) => {
    const angle = index / size * Math.PI * 2 + group * 1.13;
    const radius = size === 2 ? 0.55 : size === 3 ? 0.95 : 1.15;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    return { x: cx + dx * radius, z: cz + dz * radius, yaw: Math.atan2(dx, dz) };
  }));
}

export function createPeClass({
  player,
  peClass,
  inventory,
  notify = () => {},
  showDialogue,
  isBusy,
  getOfficeFailed = () => false,
  canSeeFriend,
  onSeeFriend = () => {},
  onMeetFriend = () => {},
  onMapIntel = () => {},
  onFade = notify,
  onHelpRearWall = () => {},
}) {
  const { teacher, students, origin, friendIndex } = peClass;
  const friend = students[friendIndex];
  const groupSpots = studentSpots();
  let groupIndex = 0;
  const layout = students.map((_, index) => index === friendIndex
    ? FRIEND_SPOT
    : groupSpots[groupIndex++ % groupSpots.length]);
  const friendEye = friend?.position.clone();
  let stage;
  let met;
  let seen;
  let signed;
  let rearWall;
  let dogHole;
  let openCard;
  let elapsed;
  let patrolIndex;

  const hasSignedSlip = () => signed || inventory.has(SIGNED_SLIP);
  const canSign = () => inventory.has(BLANK_SLIP) && !hasSignedSlip();
  const option = (text, onSelect, props) => ({ text, onSelect, ...props });
  const advance = next => () => { stage = next; present(); };
  const finish = next => () => { stage = next; };

  function signSlip() {
    stage = 'return';
    if (!canSign()) return;
    // 原地换背包里的那一格，保留当前选中物品，也允许满背包时签字。
    if (inventory.getState && inventory.select && inventory.replaceSelected) {
      const { slots, selected } = inventory.getState();
      const index = slots.findIndex(item => item?.id === BLANK_SLIP);
      inventory.select(index);
      signed = inventory.replaceSelected(SIGNED_SLIP, '请假条');
      inventory.select(selected);
    } else if (inventory.remove(BLANK_SLIP)) {
      signed = inventory.add(SIGNED_SLIP, '请假条');
      if (!signed) inventory.add(BLANK_SLIP, '请假条（未签名）');
    }
    if (signed) onFade(SIGN_FADE);
  }

  function acceptRoute({ showHole = false, help = true } = {}) {
    stage = 'return';
    const changed = !rearWall || (showHole && !dogHole);
    rearWall = true;
    dogHole ||= showHole;
    if (changed) {
      onMapIntel({ rearWall, dogHole });
      onFade('地图已更新');
    }
    if (help) onHelpRearWall();
  }

  function routeMenu(returning = false) {
    const options = [];
    const blank = canSign();
    if (blank) options.push(option(returning ? '我拿到条了' : '条子我拿到了，帮我签一下。', advance('sign')));
    if (!blank) {
      const text = hasSignedSlip()
        ? '先等等，我还想问问后墙。'
        : returning ? '我还想问问后墙。' : '我没拿到请假条，还有别的办法吗？';
      options.push(option(text, advance('wall')));
    }
    if (getOfficeFailed()) options.push(option('我被赶出来了，应该是拿不到请假条了。', advance('office-failed')));
    if (blank) options.push(option('正门太惹眼，我还是想看看后墙。', advance('keep-slip')));
    if (returning || hasSignedSlip()) options.push(option('没事', finish('return')));
    return { text: returning ? '咋了？' : '那么你想让我怎么帮你啊？', options };
  }

  function dialogueForStage() {
    switch (stage) {
      case 'intro': return {
        text: '你好哦，找我干嘛',
        options: [option('....', advance('offer'))],
      };
      case 'offer': return {
        text: '要溜出去啊，你这……行呗，你去帮我小卖部带一瓶可乐，我告诉你怎么办。',
        options: [option('行，我去小卖部。', finish('cola'))],
      };
      case 'cola': return {
        text: '怎么说，买到了吗？',
        options: [
          option('买到了', () => {
            if (inventory.remove(COLA)) advance('routes')();
          }, { disabled: !inventory.has(COLA), hint: '需要一瓶可乐' }),
          option('没呢，马上。', finish('cola')),
        ],
      };
      case 'sign': return canSign() ? { text: '行。', options: [option('收好请假条', signSlip)] } : routeMenu();
      case 'return': return routeMenu(true);
      case 'wall': return {
        text: '正门没条子不好走。后墙倒是可以试试，但之前有人在那被抓了，现在有老师巡查。墙也挺高的，你要想去可以试试。',
        options: [
          option('行，那具体怎么办？', advance('wall-details')),
          option('算了，我还是去办公室试一下拿条子吧。', finish('return')),
        ],
      };
      case 'wall-details': return {
        text: '你去食堂西边看看，找个东西垫脚，椅子啊什么的都行，然后避开老师。',
        options: [option('明白了', () => acceptRoute())],
      };
      case 'office-failed': return {
        text: '被赶出来了？那张条子现在估计不好拿了。要么等这阵过去，要么就别盯正门了，去后墙试试。',
        options: [option('后墙在哪？', advance('wall-or-hole'))],
      };
      case 'wall-or-hole': return {
        text: '后墙在食堂西边。之前有人翻墙被抓了，那边有巡查老师，墙也挺高。不过还有个简单的，爬狗洞出去，你怎么选？',
        options: [
          option('还是翻墙吧，爬狗洞有点跌份了。', advance('wall-answer')),
          option('爬，爬的就是狗洞。狗洞在哪，怎么爬啊？', advance('hole-answer')),
        ],
      };
      case 'wall-answer': return {
        text: '……好的。你到时候找点东西垫脚，别被抓了。',
        options: [option('明白了', () => acceptRoute({ showHole: true }))],
      };
      case 'hole-answer': return {
        text: '洞在食堂北面，之前被学校封了。你可以去运动场南面的器材室找合适的工具打开它。狗洞那边没有老师，弄开就能钻过去。',
        options: [option('明白了', () => acceptRoute({ showHole: true, help: false }))],
      };
      case 'keep-slip': return {
        text: '也行，条子你先留着。后墙在食堂西边，主要得避开巡查老师。',
        options: [option('明白了', () => acceptRoute())],
      };
      default: return routeMenu();
    }
  }

  function present() {
    if (openCard || isBusy?.()) return false;
    const { text, options } = dialogueForStage();
    const card = {
      speaker: '张三', text,
      options: options.map(choice => ({
        ...choice,
        onSelect: () => {
          if (openCard !== card || choice.disabled) return;
          openCard = null;
          choice.onSelect();
        },
      })),
    };
    openCard = card;
    if (!showDialogue(card)) {
      openCard = null;
      return false;
    }
    if (!met) {
      met = true;
      seen = true;
      onMeetFriend();
    }
    return true;
  }

  const friendSpot = {
    id: 'pe-class-friend',
    type: 'friend',
    label: '与张三交谈',
    mesh: friend || teacher,
    isNearby({ body: { pos } }) {
      return !!friend?.visible && Math.abs(pos.y - friend.position.y) < 2 &&
        Math.hypot(pos.x - friend.position.x, pos.z - friend.position.z) < 1.8;
    },
    interact() {
      return !!friend?.visible && present();
    },
  };

  function placeClass() {
    openCard = null;
    elapsed = 0;
    patrolIndex = 1;
    students.forEach((model, index) => {
      const { x, z, yaw } = layout[index];
      model.visible = true;
      model.position.set(x, 0.09, z);
      model.rotation.y = yaw;
    });
    const [x, z] = PATROL[0];
    teacher.position.set(x, origin.y + 0.08, z);
    teacher.rotation.y = Math.PI;
    setTeacherWalking(teacher, false, 1, 0);
  }

  function reset() {
    stage = 'intro';
    met = seen = signed = rearWall = dogHole = false;
    placeClass();
  }

  function update(dt) {
    if (openCard && isBusy && !isBusy()) openCard = null;
    elapsed += dt;
    for (let i = 0; i < students.length; i += 1) {
      students[i].rotation.y = layout[i].yaw + Math.sin(elapsed * 0.9 + i * 1.7) * 0.09;
    }
    if (!seen && friend?.visible && canSeeFriend) {
      friendEye.copy(friend.position).y += 1.1;
      if (canSeeFriend(friendEye)) {
        seen = true;
        onSeeFriend();
      }
    }
    const [x, z] = PATROL[patrolIndex];
    const dx = x - teacher.position.x;
    const dz = z - teacher.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= 0.03) {
      patrolIndex = (patrolIndex + 1) % PATROL.length;
      return;
    }
    const step = Math.min(distance, 1.35 * dt);
    teacher.position.x += dx / distance * step;
    teacher.position.z += dz / distance * step;
    teacher.rotation.y = Math.atan2(-dx, -dz);
    setTeacherWalking(teacher, true, 1.35, dt);
  }

  function serialize() {
    return { stage, met, seen, signed, rearWall, dogHole };
  }

  function restore(saved) {
    signed = saved?.signed === true || inventory.has(SIGNED_SLIP);
    stage = STAGES.has(saved?.stage) ? saved.stage : signed ? 'routes' : 'intro';
    met = saved?.met === true;
    seen = met || saved?.seen === true;
    dogHole = saved?.dogHole === true;
    rearWall = dogHole || saved?.rearWall === true;
    placeClass();
  }

  reset();

  return {
    update,
    getState: () => ({ phase: 'dismissed', dismissed: true, moving: 0, ...serialize() }),
    getFriendPosition: () => ({ x: FRIEND_SPOT.x, z: FRIEND_SPOT.z }),
    serialize,
    restore,
    reset,
    onRaidStart: () => { openCard = null; },
    interactables: [friendSpot],
    isBusy: () => !!openCard,
  };
}
