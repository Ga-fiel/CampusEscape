const FRIEND_SPOT = { x: 60.8, z: 51.7, yaw: -Math.PI / 4 };
const GROUPS = [
  [61.0, 7.5, 2], [73.0, 11.5, 3], [93.5, 6.0, 3],
  [102.0, 15.5, 3], [58.5, 23.5, 3], [81.0, 19.0, 4],
  [101.5, 35.5, 4], [68.0, 40.0, 3], [88.5, 47.5, 4],
];
const COLA = 'cola';
const BLANK_SLIP = 'leave-slip-blank';
const SIGNED_SLIP = 'leave-slip';
const SIGN_FADE = '好了，出门的时候自然点，别自己先露怯。';
const STAGES = new Set([
  'intro', 'offer', 'cola', 'routes', 'return', 'sign', 'wall', 'wall-details',
  'hole-answer', 'keep-slip',
]);
const LEGACY_STAGES = new Map([
  ['office-failed', 'wall'], ['wall-or-hole', 'wall'], ['wall-answer', 'wall-details'],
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
  onConversationFinished = () => {},
}) {
  const { students, friendIndex } = peClass;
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
  let routeChoice;

  const hasSignedSlip = () => signed || inventory.has(SIGNED_SLIP);
  const canSign = () => inventory.has(BLANK_SLIP) && !hasSignedSlip();
  const option = (text, onSelect, props) => ({ text, onSelect, ...props });
  const advance = next => () => { stage = next; present(); };
  const finish = (next, complete) => () => {
    stage = next;
    complete?.();
    onConversationFinished();
  };

  function signSlip() {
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
    if (signed) {
      routeChoice = 'signed';
      onFade(SIGN_FADE);
    }
  }

  function acceptRoute(route, showMapFade = false) {
    routeChoice = route;
    const showHole = route === 'hole';
    const changed = !rearWall || (showHole && !dogHole);
    rearWall = true;
    dogHole ||= showHole;
    if (changed) onMapIntel({ rearWall, dogHole });
    if (showMapFade) onFade('地图已更新');
    if (!showHole) onHelpRearWall();
  }

  function routeMenu() {
    const options = [];
    if (canSign()) {
      options.push(option('条子我拿到了，帮我签一下。', advance('sign')));
      options.push(option('正门太惹眼，我还是想看看后墙。', advance('keep-slip')));
    } else {
      const text = hasSignedSlip()
        ? '先等等，我还想问问后墙。'
        : '我没拿到请假条，还有别的办法吗？';
      options.push(option(text, advance('wall')));
    }
    if (getOfficeFailed()) options.push(option('我被赶出来了，应该是拿不到请假条了。', advance('wall')));
    if (hasSignedSlip()) options.push(option('没事', finish('return')));
    return { text: '那么你想让我怎么帮你啊？', options };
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
      case 'sign': return { text: '行', options: [option('收好请假条', finish('return', signSlip))] };
      case 'return': return {
        text: '咋了',
        options: [
          option('我拿到条了', advance('sign'), { disabled: !canSign(), hint: '需要未签字请假条' }),
          option('没事', finish('return')),
        ],
      };
      case 'wall': return {
        text: '正门没条子不好走的。后墙倒是可以试试，但是之前有人在那被抓了现在那边有老师巡查而且墙比较高不会很好爬你要想去可以试试，但是也可以试试爬狗洞这个不太好说。',
        options: [
          option('后墙是什么情况', advance('wall-details')),
          option('狗洞是什么情况', advance('hole-answer')),
          option('算了我还是去办公室试一下拿条子吧', finish('return', () => { routeChoice = 'office'; })),
        ],
      };
      case 'wall-details': return {
        text: '我不太清楚现在，你要去那个地方看看，找个东西踮脚，椅子啊什么的都行，然后避开老师就好',
        options: [option('明白了', finish('return', () => acceptRoute('wall')))],
      };
      case 'hole-answer': return {
        text: '那个洞没开开，之前被学校补上了，在食堂北面，你看看能不能在运动场南面的器材室找合适的东西给他打开，狗洞那边没有老师，翘起来还是比较安全的',
        options: [option('明白了', finish('return', () => acceptRoute('hole', true)))],
      };
      case 'keep-slip': return {
        text: '也行，条子你先留着。去食堂西边，用响动引开守铁门的老师。',
        options: [option('明白了', finish('return', () => acceptRoute('wall', !rearWall)))],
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
    mesh: friend,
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
    students.forEach((model, index) => {
      const { x, z, yaw } = layout[index];
      model.visible = true;
      model.position.set(x, 0.09, z);
      model.rotation.y = yaw;
    });
  }

  function reset() {
    stage = 'intro';
    met = seen = signed = rearWall = dogHole = false;
    routeChoice = null;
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
  }

  function serialize() {
    return { stage, met, seen, signed, rearWall, dogHole, routeChoice };
  }

  function restore(saved) {
    signed = saved?.signed === true || inventory.has(SIGNED_SLIP);
    const savedStage = LEGACY_STAGES.get(saved?.stage) ?? saved?.stage;
    stage = STAGES.has(savedStage) ? savedStage : signed ? 'routes' : 'intro';
    if (stage === 'sign' && !canSign()) stage = 'return';
    met = saved?.met === true;
    seen = met || saved?.seen === true;
    dogHole = saved?.dogHole === true;
    rearWall = dogHole || saved?.rearWall === true;
    routeChoice = saved?.routeChoice ?? (signed ? 'signed' : rearWall ? 'wall' : null);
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
