import * as THREE from '../../vendor/three/three.module.js';
import { setTeacherLookAt, setTeacherWalking } from '../actors/npc.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';

// 食堂阿姨：在大厅里巡一圈，隔一阵进后厨看火。
//
// 机制（照一楼关卡方案）：
//   · 视野 10 米、正面约 ±40°，看到玩家就喊一句、当场加一截可疑度（有冷却）。
//   · 蹲着潜行时视距压到 5.5 米、锥角收到 ±30° —— 蹲下有用，这是全项目的统一规则
//     （教室老师蹲 6.5 / 站 18，主任蹲 6.5 / 站 22，办公室蹲 1.6 / 站 3.0）。
//   · 喊完之后不会走开：她朝玩家走近到 3.6 米，站定盯 3.5 秒再回去干活。
//     原来喊完就继续推车走人，玩家完全没有"被盯上"的感觉。
//   · 每 32 秒进一次后厨，离开 9 秒 —— 那 9 秒是玩家穿过大厅的窗口。
//   · 只在大厅内追人，玩家跑出食堂她就不追了（食堂是她干活的地方）。
//   · 台词只在【食堂内部】播报：她在食堂里嘀咕，操场上 / 教学楼里的人不该听见。
//
// 走路为什么用 A*（createNpcNavigation）：
//   原来她沿 z = 9.6 这条通道直线来回，进后厨是**直接传送**到门口、
//   待 12 秒再**传送**回来，玩家一眼就能看出她在瞬移。
//   现在后厨那扇门注册成 door，A* 会在她走到门边时自己把门推开、穿过去。

// 食堂室内地面：tiledFloor 铺在 GY + 0.05 = 0.03。
// 注意这块地砖是 noCollide 的，物理地面是 school.js 那块大地的 -0.02，
// 所以 nav.body 每帧会被重力往下拉 —— 由 pinToFloor() 钉回来。
const FLOOR_Y = 0.03;
// 取餐口前的通道：后厨隔断在 z = 8.0，第一排餐桌从 z = 11.1 起。
const LANE_Z = 9.6;
// 巡逻步速：和玩家正常走路一样（player.js 的 WALK = 3.3）。
// 原来 1.45 太慢，玩家在食堂里随便走两步就把她甩开了，"被盯上"完全没有压迫感。
const SPEED = 3.3;
const CHASE_STEP = 3.9;     // 喊话后走近玩家的速度（略快于玩家走速，但跑起来仍能甩掉）
// 后厨"有事"时的奔跑速度。灶上还炖着东西，她是一路小跑回去的。
const RUN_SPEED = 4.6;      // 明显快于巡逻（3.3），看得出"有事"
// 视线 / 听力加强：原来 10 米 + ±40°，玩家站在大厅对角她就看不见。
// 现在 16 米 + ±55°，基本覆盖半个食堂；听觉单独给一档，隔墙也能听个大概。
const SIGHT = 16.0;
const CONE = 0.96;
const HEAR_RANGE = 13.0;    // 听觉半径：不用在视锥里，弄出动静就能听见
// 蹲着时的视距 / 锥角：蹲下必须真的有用，否则潜行玩法在食堂这一段直接失效。
const SIGHT_CROUCH = 8.5;
const CONE_CROUCH = 0.68;
// 边走边看路：朝行进方向，再往大厅（+Z）偏这么多。
const VIEW_OFFSET = 0.45;
const HEAT_ON_SIGHT = 8;
const HEAT_COOLDOWN = 12;   // 两次喊话之间至少隔 12 秒
// 每 60 秒进一次后厨。原来是 32 秒 —— 巡逻一圈（6 点 + 站定）约 55 秒，
// 32 秒的周期意味着她**永远走不完一圈**就被叫回去，回来又从点 0 重来，
// 玩家看到的就永远是"同一条边走两遍"（用户 m06166 的抱怨就是这么来的）。
const KITCHEN_PERIOD = 60;
const KITCHEN_STAY = 9;     // 在后厨待 9 秒
// 喊完之后盯人多长时间、走近到多远。
const WATCH_TIME = 3.5;
const WATCH_NEAR = 3.6;
// 盯完人回到岗位后的短暂冷却。
// 不加这个的话，玩家只要站在大厅不动，她"回到巡逻点 → 立刻又看见 → 又盯上"，
// 实测 t=91.3s 刚切回 patrol、t=91.4s 就又被吸进 watching，看起来像卡住循环。
// 有这 2 秒她至少能真的走开几步，玩家也读得出"她放弃了"。
const WATCH_COOLDOWN = 2.0;
// ---- 全校搜捕 ----
// 平时她"不追人"（食堂是她干活的地方，跑出去追学生不合理）。
// 但全校搜捕是广播点名，这时候她也得出食堂追 —— 用户原话：
// "全校搜捕期间，所有 NPC 都会自动往你这边赶并且获得大量的移动速度加成，
// 而且找到你了不会触发各自的对话，你是直接死的"。
// 速度必须明显高于玩家跑速 5.6，否则按住 Shift 就永远安全。
const RAID_SPEED = 7.4;
const RAID_CATCH = 1.6;

// 后厨隔断 z 和门洞。对应 campus.js：CANTEEN.z1 = 2，KZ = z1 + 6.0 = 8.0，
// BACKDOOR = [x2 - 4.2, x2 - 2.4] = [-42.2, -40.4]，门中心 -41.3。
const KZ = 8.0;
const DOOR_CX = -41.3;
const DOOR_HALF = 0.95;
// 食堂平面范围（campus.js 的 CANTEEN 没导出，这里抄一份）。
// 只用来判断"玩家是不是在食堂里"，决定台词要不要播出去。
const CANTEEN = { x1: -66, x2: -38, z1: 2, z2: 34 };
// 食堂内部净高（campus.js 的 CANTEEN.h = 7.4）。判"玩家还在食堂里"时必须带上
// 这个上限：原来只判 x/z，玩家站在楼顶或墙外也算在食堂内。
// 更重要的一层：二楼（y ≈ 3.55）也属于食堂 —— 玩家上楼拿废椅子再下来，
// 不能算"离开食堂又重新进来"，否则会重复触发对话（用户报的
// "上楼拿完椅子下楼又触发了一次对话，一次进入食堂只用触发一次对话"）。
const CANTEEN_H = 7.4;

// 大厅巡逻点。
//
// 【三次返工记录，别再退回老写法】
//  ① 最初 4 个点里有 3 个挤在同一条 z = 9.6 的线上 —— 实际就是"西端 ←→ 东端"
//    来回折返，永远不去餐桌区。
//  ② 改成 6 点环后覆盖面只占西北半边（x -62~-44 / z 9.6~26），东南角不去。
//  ③ 改成 10 点贴边一整圈后，实测**每轮只走得到前 3~4 个点就被 KITCHEN_PERIOD
//    叫回后厨**，回来又站回点 0 重新开始 —— 后 5 个点永远走不到，
//    观感还是"老在同一个区域转"（用户 m06166 就是这个）。
//    实测数据：32 秒只走 3 个点（含站定），10 点一圈要 100 秒左右。
//
// 现在：**6 个点，正好四角 + 两个中部**，周长约 82m。实测有效移动速度约
// 1.9 m/s（含转身与站定），一圈 ≈ 43 秒行走 + 12 秒站定 ≈ 55 秒，
// 与 KITCHEN_PERIOD = 60 匹配 —— 每轮都能完整走完一圈再回后厨。
//
// 坐标全部落在餐桌列间 / 行间的空隙正中：
//   列空隙 x = -64.5(贴西墙) / -57.5 / -50.9 / -44.3
//   行空隙 z = 9.6(取餐区) / 14.5 / 20.3 / 26.1 / 32(南侧)
// 餐桌是 4 列 × 4 排，桌心 x = -60.8/-54.2/-47.6/-41.0、z = 11.6/17.4/23.2/29.0，
// 桌宽 4.4、椅子再往外 0.25，所以这些空隙都在 2.2 米以上，走位不会蹭到。
const PATROL = [
  new THREE.Vector3(-44.3, FLOOR_Y, 9.6),    // 东北角（取餐口东端，也是离后厨门最近的点）
  new THREE.Vector3(-64.5, FLOOR_Y, 9.6),    // 西北角
  new THREE.Vector3(-64.5, FLOOR_Y, 32.0),   // 西南角
  new THREE.Vector3(-44.3, FLOOR_Y, 32.0),   // 东南角
  new THREE.Vector3(-50.9, FLOOR_Y, 20.3),   // 餐桌区中部
  new THREE.Vector3(-57.5, FLOOR_Y, 14.5),   // 餐桌区西中部
];
// 每个巡逻点站定的秒数。不停顿的话她就是一台匀速扫地机 ——
// 用户说的"奇怪"有一半来自"永远在匀速移动、从不停下来"。
const PATROL_PAUSE = 2.0;
// 后厨里走动的点：案板南边 → 中间空地 → 灶台南边。
// 原来进后厨就是站在 (-44.2, 5.8) 一动不动 12 秒，看起来像模型卡住了。
// 现在她在灶台和案板之间来回走两趟，像真的在忙。
const KITCHEN_ROUTE = [
  new THREE.Vector3(-44.2, FLOOR_Y, 5.8),
  new THREE.Vector3(-52.0, FLOOR_Y, 6.3),
  new THREE.Vector3(-59.5, FLOOR_Y, 6.3),
];

// 喊话台词按次数轮换。原来只有一句，玩家在食堂里待久了会看到同一句话反复刷。
const LINES = [
  '食堂阿姨：哎，还没到饭点呢，你上这儿来干什么？',
  '食堂阿姨：又是你。这个点食堂不开放。',
  '食堂阿姨：同学，这儿不是你该待的地方。',
  '食堂阿姨：我记住你长什么样了啊。',
  '食堂阿姨：再不走我可要喊人了。',
];

// ---- 触发式台词 ----
// 上面的 LINES 只覆盖"她看见玩家"这一个事件，所以她整场只会说同一类话。
// 下面这几组挂在具体动作上，让她对"你干了什么"有反应，而不是对"你在不在"有反应。

// 第一次踏进食堂。只播一次，作用是让玩家立刻认出"这是食堂的 NPC"，
// 而不是莫名其妙挨一顿骂。
const LINE_FIRST = '食堂阿姨：哎，同学，找谁呢？饭点还早呢。';
// 玩家钻进后厨。后厨是钳子 / 废椅子的必经之地，原来玩家跟进去毫无反馈。
const LINE_KITCHEN = '食堂阿姨：后厨不能进！手上都是油，别乱碰。';
// 玩家坐大厅餐桌椅。全大厅 32 把椅子都能坐，所以只在她看得见时、
// 且间隔够久才说一次 —— 否则"坐下"这个动作会变成很烦的扣分项。
const LINE_SEAT = '食堂阿姨：还没到饭点呢，先起来。';
// 玩家搬起杂物间那把废椅子。这句是全场唯一一句"带线索"的台词：
// 椅子是翻墙路线的关键道具，她这一句等于把线索自然说出来，
// 比墙上那张便条显眼得多 —— 所以它不加可疑度，是提醒不是责备。
const LINE_CHAIR = '食堂阿姨：哎哎哎，那把椅子腿是坏的，摔了算谁的？';
// 玩家扛着坏椅子从二楼往下走时的提醒。
// 和 LINE_CHAIR 不是同一件事：那句是"你搬起来了"，这句是"你正扛着它下楼梯"——
// 椅子是翻墙路线的关键道具，玩家多半要从食堂二楼一路扛到后墙，
// 在楼梯上补一句"小心点用"，等于把她那句提醒落到具体动作上。
const LINE_CHAIR_DOWN = '食堂阿姨：哎——下楼当心点，那椅子腿真是坏的。';
// 玩家答应了"我这就走"却赖着不走。这句是翻脸。
const LINE_LEAVE_BROKE = '食堂阿姨：让你走你是耳朵聋是吧？出去！';
// 盯人时的短句。只在第 2 次及以后说 —— 第一次保持沉默更有压迫感。
const LINE_WATCH = '食堂阿姨：我看着你呢。';
// 从后厨回大厅时的自言自语。原来她只有去的路上会说话，回来一路沉默。
const LINE_BACK = '食堂阿姨：火关小了，能顶一会儿。';
// 玩家还没跟她照过面就把椅子扛走了 —— 这是"偷"，不是"借"。
// 用户原话：「如果没有触发过对话下楼被看到了就触发 偷偷摸摸的偷啥了！」
const LINE_SNEAK = '食堂阿姨：偷偷摸摸的偷啥了！';
// 用借口圆过一次之后再进食堂。她记得你，不再盘问，只给 5 秒离开。
// 用户原话：「第一次对话选了第二项后后面再进就说 你不是来过了吗，没事就赶紧走
// 然后5秒内离开，不然就直接被传送走」
const LINE_AGAIN = '食堂阿姨：你不是来过了吗？没事就赶紧走。';

// 触发式台词各自加多少可疑度。只有真的"违规"才加：
// 进后厨 5（禁区）、坐餐桌 2（轻微）、搬椅子 0（善意提醒）、首次 / 盯人 / 回岗 0。
const HEAT_KITCHEN = 5;
const HEAT_SEAT = 2;
// 答应了"我这就走"却赖着不走：这句谎话要付代价。
const HEAT_LEAVE_BROKE = 10;
// 没谈过话就把椅子扛走、下楼被撞见：这是"偷"。
// 用户要求「会放你走但是加的可疑值很多」—— 直接顶到接近搜捕的水平，
// 但不给 100（那等于必死），留一点操作空间。
const HEAT_SNEAK = 34;
// 承诺窗口。5 秒足够从大厅中部走到东门（大厅纵深约 20 米，走速 3.3 → 6 秒），
// 所以定 5 秒是"必须立刻动身"的意思，不是"随便逛逛"。
const LEAVE_GRACE = 5;
// 转身速度（rad/s）。7.5 ≈ 430°/s，急转半圈约 0.42 秒。
// 原来是直接赋值 rotation.y，实测单帧跳 169.8° —— 视觉上就是瞬间转向。
const TURN_RATE = 7.5;
// 同一条触发式台词之间的最小间隔，避免玩家在禁区里来回走就刷屏。
const REACT_COOLDOWN = 20;
// 坐椅子这条单独放宽：大厅 32 把椅子，坐一下就被念会毁掉"坐下"这个动作。
const SEAT_COOLDOWN = 45;

export function createCanteenLady({ world, lady, player, notify, onHeat, kitchenDoor = null, onCaught, inventory = null, showDialogue = null, dialogueOpen = () => false,
  // 玩家是否躲在完全看不见的地方（隔间门关上 / 钻进垃圾桶）。搜捕期间唯一有效的退路。
  isHidden = () => false }) {
  const nav = createNpcNavigation({
    world, actor: lady,
    // 后厨门交给 A*：它会在她走到门边时自己 interact() 推开。
    // 门没传进来（老存档 / 单测）就退化成"只在大厅巡逻"，不传送。
    doors: kitchenDoor ? [kitchenDoor] : [],
    students: [], floorY: FLOOR_Y,
    // 让她转身带惯性：nav.step 里的 face() 原来直接赋值 rotation.y，
    // 实测单帧跳 174°，外层怎么插值都被覆盖。turnRate 交给 nav 内部处理。
    turnRate: TURN_RATE,
  });
  const body = nav.body;

  // 搜捕期间能不能"伸手抓到你"。
  // 用户 (m11234)：不能只看距离 —— 隔着一堵墙贴脸站着也算"抓住"。
  // 两条射线（胸位 + 膝下），任一被挡就不算抓到。厨房隔断、餐桌、花坛砖沿
  // 这些矮障碍都能被膝下那条射线拦住。
  const touchEye = new THREE.Vector3(), touchEye2 = new THREE.Vector3();
  function canTouch(p) {
    if (Math.abs(p.y - lady.position.y) > 1.6) return false;
    touchEye.set(lady.position.x, lady.position.y + 1.35, lady.position.z);
    touchEye2.set(p.x, p.y + (player.crouching ? 0.55 : 1.30), p.z);
    if (!world.hasLineOfSight(touchEye, touchEye2)) return false;
    touchEye.y = lady.position.y + 0.45;
    touchEye2.y = p.y + 0.18;
    return world.hasLineOfSight(touchEye, touchEye2);
  }

  let phase = 'patrol';      // patrol | watching | toKitchen | inKitchen | toHall
  let wp = 0;
  // 巡逻点站定的剩余秒数。>0 时原地不动，转脸看看四周再走 ——
  // 不停顿的话她就是一台匀速扫地机，"老在小区域绕圈"的观感会加倍。
  let pauseT = 0;
  let kitchenT = KITCHEN_PERIOD;
  let awayT = 0;
  let watchT = 0;
  let watchCd = 0;
  // 这一轮盯人里有没有已经谈过话。shout() 会清成 false，谈完置 true。
  let talkedThisWatch = false;
  // 这一次"进食堂"里有没有已经谈过话。
  // 用户报的 bug："上楼拿完椅子下楼又触发了一次对话，一次进入食堂只用触发一次对话"。
  // 根因是判"还在食堂里"只看了 x/z，二楼（y ≈ 3.55）被当成"离开了食堂"，
  // 下楼回来就变成"重新进了一次"。现在改用整栋食堂的高度范围判进出，
  // 上楼/下楼不再算离开，一次进入只谈一次。
  let visitTalked = false;
  let wasInBuilding = false;
  // 这一趟进食堂有没有被她"喊过一次"。
  // 用户原话：「这个不要见到就触发，一次进食堂只会触发一次，不然拿个椅子全说了一遍」
  // —— LINES 那 5 句是"第几次进食堂"的轮换，不是"第几次被她看见"。
  // 少了这个标记，玩家上二楼拿把椅子再下来就把 5 句全听一遍。
  let visitShouted = false;
  // 有没有"正经谈过话"（她开口问、玩家答了）。和 visitTalked 不同：
  // visitTalked 是"这一趟进食堂的那一次对话额度用掉了"，而 talkedProperly 是
  // "玩家真的跟她照过面"。用户要的规则是：
  //   · 没对过话就把椅子扛走、下楼被她看见 → 「偷偷摸摸的偷啥了！」
  //   · 对过话了 → 走原来的 LINE_CHAIR / LINE_CHAIR_DOWN 那套提醒
  let talkedProperly = false;
  // 玩家拿椅子的借口是不是已经被她接受了。接受之后不再追究"偷椅子"。
  let chairExcused = false;
  // 玩家答应了"我这就走"之后的剩余时间。> 0 时她盯着门；
  // 归零还没走出食堂 → 翻脸：加可疑度 + 把人赶出门。
  let leavingT = 0;
  // 上一次"扛着椅子下楼"的提醒是不是已经说过（只在二楼→一楼那一次说）。
  let chairDownSaid = false;
  let wasCarryingUpstairs = false;
  let heatCd = 3;
  let sayCount = 0;
  // 触发式台词的状态：每句各自一条冷却 + 是否已播过。
  let firstSaid = false;
  let kitchenCd = 0;
  let seatCd = 0;
  let chairSaid = false;
  // 上一帧玩家在不在食堂内 / 坐不坐 / 有没有扛椅子 —— 用来判"动作发生了"。
  // 必须用边沿判定（这一帧有、上一帧没有），否则玩家坐在椅子上时每帧都会触发。
  let wasInside = false;
  let wasInKitchen = false;
  let wasSitting = false;
  let wasCarrying = false;
  let path = [];
  let repath = 0;
  let kitchenWp = 0;
  // 从后厨出来之后回哪个巡逻点。2 = (-44.3, 10.4)，离后厨门 (-41.3, 8.0) 最近。
  let returnWp = 0;          // 从后厨出来回到哪个巡逻点（0 = 离门最近那个）
  // 走不动了才放弃，而不是按固定秒数放弃。
  // 原来 toKitchen / toHall 用的是 "阶段计时超过 18 秒就放弃"，但实测从最西端
  // (-62.4) 走到后厨点位 (-44.2, 5.8) 的 A* 路径约 83 格 × 0.3m ≈ 25m，
  // 1.15 m/s 要走 21 秒 —— 18 秒必到不了，于是她每次都走到门口（实测
  // t=63s 到 (-42.01, 8.41)，已经进了门洞）就被超时打断、掉头回大厅。
  // 这就是"看着像走不进去"的真因。
  // 判据用"人有没有真的在挪"，不要用"到目标的距离有没有变小"：
  // 从后厨走回大厅要先穿过门洞绕出来，欧氏距离会先变大再变小，
  // 按距离判会把她刚出门的那几秒误判成卡住（实测 t=82s 就提前结束 toHall）。
  let stallT = 0;
  const STALL_LIMIT = 2.5;
  // 上一帧 nav.step 是否被调用过（不论有没有真的移动）。
  // faceTravel 用它和 nav.step 的转向互斥，避免同一帧两处都改 rotation.y
  // （叠加后角速度翻倍，实测 17.19°/帧）。
  // 注意不能用"是否移动"来判：转身死区会让 nav.step 原地转身而不移动，
  // 那时若让 faceTravel 插手朝大厅转，两边互相抵消 —— 实测她会永久卡住不动。
  let stepping = false;
  // 全校搜捕剩余秒数：> 0 时她也出食堂追人（平时只喊话不动）。
  let raidT = 0;
  let raidPath = [];
  let raidRepath = 0;

  lady.position.set(-52.5, FLOOR_Y, LANE_Z);
  lady.rotation.y = Math.PI;   // 模型正面朝 -Z，转 PI 之后面向 +Z（大厅）
  pinToFloor();

  // 地砖是 noCollide 的，物理地面在大地顶面 -0.02；不钉住的话她会一点点
  // 沉进地砖里，看起来像脚埋了 5cm。
  function pinToFloor() {
    body.pos.y = FLOOR_Y;
    body.vel.y = 0;
    body.onGround = true;
  }

  function dist2D(v) { return Math.hypot(lady.position.x - v.x, lady.position.z - v.z); }

  function inCanteen(p) {
    return p.x > CANTEEN.x1 && p.x < CANTEEN.x2 && p.z > CANTEEN.z1 && p.z < CANTEEN.z2;
  }

  // "人在食堂这栋楼里" —— 含二楼、三楼（拿废椅子要上二楼）。
  // 和 inCanteen 的区别：这个只判水平范围 + 楼高，用来识别"有没有离开食堂"。
  // 台词播放仍然用 inCanteen（大厅里说话，楼上听不见才合理）。
  function inCanteenBuilding(p) {
    if (!inCanteen(p)) return false;
    return p.y > FLOOR_Y - 1.2 && p.y < FLOOR_Y + CANTEEN_H;
  }

  // 台词只在食堂里播。她隔着大半个校园喊"还没到饭点"会被当成全校广播，
  // 玩家在操场 / 教学楼里也会看到这句话，完全不知道是从哪来的。
  function speak(text) {
    if (!inCanteen(player.body.pos)) return;
    notify(text);
  }

  // 朝向：模型正面朝 -Z 时 forward = (-sin(yaw), -cos(yaw))。
  // 要让 forward 指向 (dx, dz)，就是 yaw = atan2(-dx, -dz)。
  function yawTo(dx, dz) { return Math.atan2(-dx, -dz); }

  function withinCone(p) {
    const dx = p.x - lady.position.x;
    const dz = p.z - lady.position.z;
    const dist = Math.hypot(dx, dz);
    const sight = player.crouching ? SIGHT_CROUCH : SIGHT;
    if (dist > sight || dist < 1e-4) return false;
    const fx = -Math.sin(lady.rotation.y);
    const fz = -Math.cos(lady.rotation.y);
    const cone = player.crouching ? CONE_CROUCH : CONE;
    return (dx * fx + dz * fz) / dist >= Math.cos(cone);
  }

  // 隔着后厨隔断看不见：两人分居 z = 8.0 两侧时，只有都在门洞正前方才算看得见。
  // 原来写的是"玩家 z < 8 就直接看不见"，那是在假设阿姨永远站在大厅 ——
  // 现在她会自己走进后厨，那条判据会把"两人都在后厨"也误判成看不见。
  function blockedByPartition(p) {
    const a = lady.position.z - KZ, b = p.z - KZ;
    if (a * b >= 0) return false;
    return Math.abs(p.x - DOOR_CX) > DOOR_HALF || Math.abs(lady.position.x - DOOR_CX) > DOOR_HALF;
  }

  // 她能不能"注意到"玩家的动作。和 withinCone 不同，这里不管视距锥角 ——
  // 玩家在后厨门口弄出动静，她在灶台边也该听得见。
  // 但仍要求玩家在食堂里、同一层，且中间没隔着后厨隔断。
  function canNotice(p) {
    if (!inCanteen(p)) return false;
    if (Math.abs(p.y - FLOOR_Y) > 1.6) return false;
    if (blockedByPartition(p)) return false;
    return Math.hypot(p.x - lady.position.x, p.z - lady.position.z) <= SIGHT;
  }

  // 「被看见或听见」的统一判据。用户要求「加强视线范围和听声音」：
  //   · 看得见 → 视锥内（远处也能看见，SIGHT = 16）
  //   · 看不见但离得近 → 听得见（HEAR_RANGE = 13，绕到背后也没用）
  // 两条都要求在同一层、且中间没隔着后厨隔断。
  function withinNotice(p) {
    if (blockedByPartition(p)) return false;
    if (Math.abs(p.y - lady.position.y) > 1.6) return false;
    if (withinCone(p)) return true;
    return Math.hypot(p.x - lady.position.x, p.z - lady.position.z) <= HEAR_RANGE;
  }

  // 偷椅子被抓：她先喊那句，再弹只有一个选项的对话。
  // 用户原话：「偷偷摸摸的偷啥了！我们只有一个选项就是说自己教室缺一个椅子
  // 来拿一下，会放你走但是加的可疑值很多」
  function catchSneak() {
    const p = player.body.pos;
    turnTo(yawTo(p.x - lady.position.x, p.z - lady.position.z), 1);
    react(LINE_SNEAK);
    const shown = showDialogue({
      speaker: '食堂阿姨',
      text: '偷偷摸摸的偷啥了！',
      options: sneakOptions(),
    });
    if (shown) {
      talkedThisWatch = true;
      visitTalked = true;
      phase = 'talking';
      path = []; repath = 0;
    }
    return shown;
  }

  // 触发式台词统一入口。它和 shout() 的区别：
  //   · shout() 是"她主动发现你"，加可疑度 + 进入盯人；
  //   · react() 是"你干了一件事，她顺口说一句"，多数不加可疑度，也不进盯人。
  // 台词仍然只在食堂内播（speak 自带门禁），玩家在操场上看不到食堂里的碎嘴。
  function react(text, heat = 0) {
    speak(text);
    if (heat > 0) {
      onHeat(heat);
      speak(`食堂阿姨盯上你了 · 可疑度 +${heat}%`);
    }
  }

  function shout() {
    // 用借口圆过一次之后（chairExcused），她不再盘问，直接赶人：
    // 「你不是来过了吗，没事就赶紧走」+ 5 秒窗口，超时直接传送出去。
    // 用户原话：「第一次对话选了第二项后后面再进就说 你不是来过了吗，没事就赶紧走
    // 然后5秒内离开，不然就直接被传送走」
    // 这条不加可疑度 —— 已经被记住了，再涨分只是重复惩罚。
    if (chairExcused) {
      if (visitShouted) return;
      visitShouted = true;
      heatCd = HEAT_COOLDOWN;
      speak(LINE_AGAIN);
      leavingT = LEAVE_GRACE;
      phase = 'patrol';
      path = []; repath = 0; stallT = 0;
      return;
    }
    // 一次进食堂只喊一次。
    // 用户原话：「这个不要见到就触发，一次进食堂只会触发一次，不然拿个椅子全说了一遍」
    // —— LINES 那 5 句是"第几次进食堂"的轮换，不是"第几次被她看见"。
    // 原来每次 shout() 都 sayCount += 1，玩家上二楼拿把椅子再下来，
    // 就把 5 句全听了一遍，读起来像她在复读机。
    if (visitShouted) return;
    visitShouted = true;
    // 这一次进食堂还没谈过 → 直接叫住对话，不再走"喊一句 → 走近 → 再谈"三段式。
    // 用户原话："在你进入食堂后，他看到你就直接触发对话"。
    // 之前是 shout() 先喊一句（还加 8 点可疑度），再花几秒走到 3.6 米内才弹对话，
    // 玩家常常在她走过来之前就跑掉了，等于这段对话根本见不到。
    if (!visitTalked && !player.sitting && showDialogue) {
      if (startTalk()) return;
    }
    heatCd = HEAT_COOLDOWN;
    sayCount += 1;
    onHeat(HEAT_ON_SIGHT);
    speak(LINES[(sayCount - 1) % LINES.length]);
    speak(`食堂阿姨盯上你了 · 可疑度 +${HEAT_ON_SIGHT}%`);
    // 盯人期间原来全程沉默 3.5 秒，很尴尬。第 2 次及以后补一句短话；
    // 第一次保持沉默更有压迫感（"她一句话不说，就这么看着你"）。
    if (sayCount >= 2) speak(LINE_WATCH);
    // 喊完不是走开，而是朝玩家走过去盯着看。玩家想脱身就得离开食堂或者绕开她。
    phase = 'watching';
    watchT = WATCH_TIME;
    talkedThisWatch = false;     // 新的一次盯人，允许再谈一次
    path = [];
    repath = 0;
    stallT = 0;
  }

  // ---- 被盯住之后的对话 ----
  // 站定之后弹一次对话。两条路：
  //   · 承诺"我这就走"—— 她给你 5 秒。5 秒内没走出食堂，她当场翻脸：
  //     加可疑度 + 直接把你赶出去（传送到门外）。这是"说谎有代价"。
  //   · 报"老师让我来拿椅子"—— 借口成立，她信了，但这话本身很可疑（+8），
  //     而且你可以名正言顺留在食堂。等于拿可疑度换通行权。
  // 原来还有一条"送辣条"的选项（小卖部柜台能拿到），按用户要求已删掉。
  function talkOptions() {
    return [
      {
        text: '我这就走',
        hint: '5 秒内必须走出食堂',
        onSelect() {
          speak('食堂阿姨：走吧走吧，别让我再看见你。');
          // 给她一个承诺窗口：5 秒内走出食堂就没事。
          // 用承诺而不是立刻放行，是因为"我这就走"这句话如果零成本，
          // 玩家会把它当成万能免死牌，站着不动也能白拿一次豁免。
          leavingT = LEAVE_GRACE;
          endTalk();
        },
      },
      {
        text: '老师让我来拿那把坏椅子',
        hint: '她信了，但你被记住了',
        onSelect() {
          speak('食堂阿姨：椅子？……行吧，拿了赶紧走，别乱翻。');
          onHeat(8);
          speak('食堂阿姨半信半疑 · 可疑度 +8%');
          chairExcused = true;
          endTalk();
        },
      },
    ];
  }

  // 偷椅子被抓现行时的唯一选项。用户要求：「我们只有一个选项就是说自己教室缺
  // 一个椅子来拿一下，会放你走但是加的可疑值很多」。
  // 没有"我这就走"这种便宜选项 —— 已经扛着椅子被抓，只能认，而且代价很重。
  function sneakOptions() {
    return [
      {
        text: '我们教室缺一个椅子，我来拿一下',
        hint: '她放你走，但你被记住了',
        onSelect() {
          speak('食堂阿姨：缺椅子你跟班主任说啊，跑这儿自己拿？');
          onHeat(HEAT_SNEAK);
          speak(`食堂阿姨记住了你 · 可疑度 +${HEAT_SNEAK}%`);
          chairExcused = true;
          endTalk();
        },
      },
    ];
  }

  // 谈完统一收尾：回巡逻，并给一段冷却，免得刚关对话又立刻被盯上。
  function endTalk() {
    watchCd = WATCH_COOLDOWN;
    phase = 'patrol';
    path = []; repath = 0; stallT = 0;
  }

  function startTalk() {
    if (!showDialogue) return false;
    const p = player.body.pos;
    turnTo(yawTo(p.x - lady.position.x, p.z - lady.position.z), 1);
    const shown = showDialogue({
      speaker: '食堂阿姨',
      text: '哎，你等等。这个点儿在食堂里转悠什么呢？',
      options: talkOptions(),
    });
    // 已经有一个对话框在弹（主任盘问之类）：这次不弹，等下一次站定再试。
    if (shown) {
      talkedThisWatch = true;
      visitTalked = true;        // 这一趟进食堂的"唯一一次对话"已经用掉了
      talkedProperly = true;     // 真的照过面了 —— 之后搬椅子走"提醒"而不是"抓偷"
      phase = 'talking';
      path = []; repath = 0;
    }
    return shown;
  }

  // 触发式台词的总调度。每帧调一次，用"边沿判定"识别动作发生的那一瞬间。
  // 之所以全部集中在这里，是因为这些条件要跟"她在干什么"解耦 ——
  // 她在后厨忙活时玩家坐大厅椅子，她一样会出声。
  function checkReactions(dt) {
    if (kitchenCd > 0) kitchenCd -= dt;
    if (seatCd > 0) seatCd -= dt;

    const p = player.body.pos;
    const inside = inCanteen(p) && Math.abs(p.y - FLOOR_Y) <= 1.6;
    // 后厨区：隔断以北（z < KZ）。玩家钻进去就是违规。
    const inKitchenArea = inside && p.z < KZ;
    const carrying = !!(inventory && inventory.has('chair'));

    // ---- 第一次进食堂 ----
    // 只播一次，且要求她大概在附近（同一个大厅）—— 否则玩家从最南端侧门溜进来、
    // 她在最西头，凭空冒出一句"找谁呢"会很突兀。
    if (!firstSaid && inside && !wasInside) {
      const near = Math.hypot(p.x - lady.position.x, p.z - lady.position.z) <= 16;
      if (near) {
        firstSaid = true;
        react(LINE_FIRST);
      }
    }

    // ---- 玩家钻进后厨 ----
    // 边沿：这一帧在后厨、上一帧不在后厨。
    // 不能拿 wasInside（食堂内）当判据 —— 玩家从大厅走进后厨时
    // "在食堂内"这件事自始至终为真，条件永远不成立。
    // 加可疑度：后厨是明确的禁区，这条要有点代价。
    if (inKitchenArea && !wasInKitchen && kitchenCd <= 0) {
      kitchenCd = REACT_COOLDOWN;
      react(LINE_KITCHEN, HEAT_KITCHEN);
    }

    // ---- 玩家搬起废椅子 ----
    // 用户原话：「如果没对过话就拿到椅子那阿姨对应的文本就不要触发」
    // —— 没谈过话就把椅子扛起来时，LINE_CHAIR 那句善意的提醒**不播**。
    // 真正的反应放在"下楼被看见"那一处（见下面的 carryingUpstairs 分支）。
    if (carrying && !wasCarrying && !chairSaid) {
      chairSaid = true;
      if (talkedProperly || chairExcused) react(LINE_CHAIR);
    }

    // ---- 玩家坐大厅餐桌椅 ----
    // 只在她看得见（视锥内）时才管，否则玩家在她背后坐下也会被念，很出戏。
    if (player.sitting && !wasSitting && inside && seatCd <= 0 && withinCone(p) && !blockedByPartition(p)) {
      seatCd = SEAT_COOLDOWN;
      react(LINE_SEAT, HEAT_SEAT);
    }

    // ---- 玩家扛着坏椅子从二楼下到一楼 ----
    // 和 LINE_CHAIR（"你搬起来了"）不是同一件事：椅子是翻墙路线的关键道具，
    // 玩家扛上它之后多半要一路从食堂二楼走到后墙，楼梯是必经之路。
    // 判据用 y 从二楼掉到一楼（CANTEEN_Y2 = 3.55），不管走楼梯还是跳下来。
    //
    // 两条分支，取决于有没有跟她照过面：
    //   · 谈过 → 原来那句"下楼当心点，那椅子腿真是坏的"（善意提醒，不加可疑度）。
    //   · 没谈过 → 「偷偷摸摸的偷啥了！」+ 只有一个选项的对话，+34。
    const carryingUpstairs = carrying && p.y > 2.8;
    if (carryingUpstairs) chairDownSaid = false;
    else if (carrying && wasCarryingUpstairs && !chairDownSaid) {
      chairDownSaid = true;
      // "被看到了"才触发：必须在食堂里、在她视线/听觉范围内。
      const noticed = inside && withinNotice(p) && !blockedByPartition(p);
      if (talkedProperly || chairExcused) {
        react(LINE_CHAIR_DOWN);
      } else if (noticed && showDialogue && !dialogueOpen()) {
        catchSneak();
      }
    }
    wasCarryingUpstairs = carryingUpstairs;

    wasInside = inside;
    wasInKitchen = inKitchenArea;
    wasSitting = player.sitting;
    wasCarrying = carrying;

    // ---- 进出食堂的边沿 ----
    // 上楼拿废椅子再下楼，不算"离开又回来"：判据用整栋楼的高度范围。
    // 只有真的走出食堂水平范围（或掉出楼高）才清掉 visitTalked，
    // 下一次进门才允许再谈一次。
    const inBuilding = inCanteenBuilding(p);
    if (!inBuilding) { visitTalked = false; visitShouted = false; }
    wasInBuilding = inBuilding;
  }

  // ---- "我这就走"的承诺窗口 ----
  // 玩家答应了却赖着不走，这句谎话必须付代价，否则"我这就走"就是万能免死牌。
  // 5 秒后还在食堂里 → 加可疑度 + 直接把人从东门请出去。
  // 赶人用传送而不是"追出去"，是因为她本来就只在食堂里管人（见文件头注释）。
  function checkLeaving(dt) {
    if (leavingT <= 0) return;
    const p = player.body.pos;
    // 真的走出去了（离开食堂范围，或上了二楼不算 —— 二楼还在食堂里）：守约，没事。
    if (!inCanteen(p)) { leavingT = 0; return; }
    leavingT -= dt;
    if (leavingT > 0) return;
    leavingT = 0;
    speak(LINE_LEAVE_BROKE);
    onHeat(HEAT_LEAVE_BROKE);
    speak(`食堂阿姨把你赶了出去 · 可疑度 +${HEAT_LEAVE_BROKE}%`);
    // 东门在 x2 那面墙的 z 13.6~18.4，把玩家放到门外 1.6 米处，朝东。
    player.teleport(new THREE.Vector3(CANTEEN.x2 + 1.6, 0.05, 16.0), -Math.PI / 2);
    watchT = 0;
    watchCd = WATCH_COOLDOWN;
    phase = 'patrol';
    path = []; repath = 0; stallT = 0;
  }

  // 走到 dest，到了返回 true。  // repath 节流 0.6s；吃点阈值 0.22 必须大于单步位移（1.15 m/s × 0.05s ≈ 0.06m），
  // 否则会一步冲过路径点、在原地来回摆 —— 和 director / classroom 是同一个坑。
  function goTo(dest, dt, speed = SPEED) {    repath -= dt;
    if (repath <= 0) { path = nav.plan(dest, 0.45); repath = 0.6; }
    while (path.length && dist2D(path[0]) <= 0.22) path.shift();
    // 路径点吃完但人还没到目标：直接朝目标走最后这一段（A* 的 reach 比吃点阈值小）。
    if (!path.length && dist2D(dest) > 0.35) path = [dest];
    const next = path[0];
    if (!next) return true;
    const px = lady.position.x, pz = lady.position.z;
    nav.step(next, speed, dt);
    pinToFloor();
    stepping = true;
    // 卡住检测：这一帧几乎没挪动就累加，超过 STALL_LIMIT 认为走不过去。
    // 用"实际位移"而不是"到目标的距离"—— 出门绕路时欧氏距离会先变大。
    if (Math.hypot(lady.position.x - px, lady.position.z - pz) > 0.02) stallT = 0;
    else stallT += dt;
    return dist2D(dest) <= 0.45;
  }

  // 把 lady.rotation.y 平滑地转向 target，返回是否还在转。
  // 原来所有地方都是 `lady.rotation.y = yawTo(...)` 直接赋值 —— 实测单帧最大
  // 跳变 169.8°/0.1s，有 9 帧超过 90°。视觉上就是"啪"地一下原地转身，
  // 这也是"诡异"的另一半来源（平移感只是其中一部分）。
  // TURN_RATE 取 7.5 rad/s（≈430°/s）：急转半圈约 0.42 秒，够快但不瞬移。
  function turnTo(target, dt) {
    let d = target - lady.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const maxStep = TURN_RATE * dt;
    if (Math.abs(d) <= maxStep) { lady.rotation.y = target; return false; }
    lady.rotation.y += Math.sign(d) * maxStep;
    return true;
  }

  // 巡逻时的朝向：由 nav.step 内部按 turnRate 平滑转向（它知道真实的下一格方向）。
  // 这里只在**这一帧没有迈步**时补一个"面朝大厅 +Z"的姿态。
  //
  // 历史坑：
  //  · 最初是 `rotation.y = Math.PI - sign(dx) * 0.30`，永远朝 +Z → 往 -X 走时横着平移。
  //  · 后来改成朝行进方向再往 +Z 偏 VIEW_OFFSET，但 nav.step 里也有一次 face()，
  //    两处同时改 rotation.y 导致角速度翻倍（实测 17.19°/帧 = 2 × 8.59° 上限）。
  //  · 现在只让 nav.step 负责行进中的转向，去掉 VIEW_OFFSET 偏置 ——
  //    偏置会让"朝行进方向"变成"斜着看"，本身也是漂移感的来源之一。
  //  · 还得避开"到达那帧"：goTo 里刚 nav.step 转过一次，path 随即被清空，
  //    如果这帧又调 faceTravel 朝大厅转，两次转向叠加 = 17.19°。用 lastMoved 互斥。
  function faceTravel(dt) {
    if (stepping) return;                      // 这一帧 nav.step 已经管过转向了
    turnTo(yawTo(0, 1), dt);                   // 站定：面朝大厅
  }

  return {
    update(dt) {
      if (heatCd > 0) heatCd -= dt;
      if (watchCd > 0) watchCd -= dt;
      const p = player.body.pos;
      stepping = false;      // 每帧重置：这一帧 nav.step 有没有管过转向

      // ---- 触发式台词 ----
      // 放在最前面（搜捕分支之前）：这些是"她对玩家动作的反应"，
      // 和她在巡逻 / 进后厨 / 追人无关，任何状态下都该生效。
      checkReactions(dt);

      // ---- "我这就走"的承诺窗口 ----
      // 放在搜捕之前：承诺是她在食堂里盯人时立的，搜捕期间这段自然被覆盖。
      checkLeaving(dt);

      // ---- 全校搜捕：出食堂追人，抓到即死 ----
      // 这段放在最前面，直接把巡逻 / 进后厨那套流程整个跳过。
      raidT = Math.max(0, raidT - dt);
      if (raidT > 0) {
        const dx = p.x - lady.position.x, dz = p.z - lady.position.z;
        const dist = Math.hypot(dx, dz);
        const here = inCanteen(lady.position);
        // 躲好了（隔间门关上 / 钻进垃圾桶）= 找不到人，停下不抓。
        // 必须放在判距离之前，否则她会隔着桶壁抓人。
        if (isHidden()) {
          setTeacherWalking(lady, false, RAID_SPEED, dt);
          setTeacherLookAt(lady, null, dt);
          return;
        }
        if (dist <= RAID_CATCH && canTouch(p)) {
          setTeacherWalking(lady, false, RAID_SPEED, dt);
          raidT = 0;
          onCaught?.('全校搜捕中被食堂阿姨堵住了。');
          return;
        }
        raidRepath -= dt;
        if (raidRepath <= 0 || !raidPath.length) {
          raidRepath = 0.45;
          raidPath = nav.plan(p, RAID_CATCH - 0.35);
          if (!raidPath.length && dist > 1) raidPath = [{ x: p.x, y: p.y, z: p.z }];
        }
        while (raidPath.length && dist2D(raidPath[0]) <= 0.25) raidPath.shift();
        const next = raidPath[0];
        if (next) nav.step(next, RAID_SPEED, dt);
        else if (dist > 0.05) {
          lady.position.x += dx / dist * RAID_SPEED * dt;
          lady.position.z += dz / dist * RAID_SPEED * dt;
        }
        pinToFloor();
        setTeacherWalking(lady, true, RAID_SPEED, dt);
        setTeacherLookAt(lady, p, dt);
        if (!here && inCanteen(p)) speak('食堂阿姨：跑什么跑，站住！');
        return;
      }

      if (phase === 'patrol') {
        if (pauseT > 0) {
          // 站定：慢慢转头扫一眼四周，不挪脚。
          // 用 sin 让她左右各看约 40°，比"杵着不动"自然，也比"一直面朝 +Z"好读。
          pauseT -= dt;
          turnTo(yawTo(0, 1) + Math.sin(pauseT * 1.6) * 0.7, dt);
          setTeacherWalking(lady, false, SPEED, dt);
        } else if (goTo(PATROL[wp], dt)) {
          // 到点了：站定 PATROL_PAUSE 秒再奔下一个点。
          wp = (wp + 1) % PATROL.length;
          path = []; repath = 0;
          pauseT = PATROL_PAUSE;
        } else {
          faceTravel(dt);
          setTeacherWalking(lady, true, SPEED, dt);
        }
        kitchenT -= dt;
        if (kitchenT <= 0 && kitchenDoor) {
          phase = 'toKitchen'; path = []; repath = 0;
          stallT = 0;
          pauseT = 0;
          // 出后厨时回到离门最近的巡逻点，而不是"进后厨前停在哪就回哪"。
          // PATROL[0] = (-44.3, 9.6) 就在后厨门 (-41.3, 8.0) 西南 4 米。
          // （原来是 2，那是旧 6 点表里的 (-44.3, 10.4)；换 10 点表后索引 2
          //   变成了西北角 (-64.5, 9.6)，她会从后厨一路走回大厅最西北。）
          returnWp = 0;
          speak('食堂阿姨：灶上还炖着东西，我去看一眼。');
        }
      } else if (phase === 'watching') {
        // 喊完之后：走近到 WATCH_NEAR，站定盯着玩家。玩家跑出食堂 / 离开这一层 /
        // 时间到了，她就回去干活。她不追出食堂 —— 那是她的岗位。
        const dx = p.x - lady.position.x, dz = p.z - lady.position.z;
        const dist = Math.hypot(dx, dz);
        const gone = !inCanteen(p) || Math.abs(p.y - FLOOR_Y) > 1.6;
        if (gone || stallT > STALL_LIMIT) {
          phase = 'patrol'; path = []; repath = 0; stallT = 0;
        } else if (dist > WATCH_NEAR) {          // 还在路上走近：这一段不消耗 watchT。
          // 原来 watchT 从喊话那一刻就开始倒计时，3.5 秒 × 1.65 m/s 只够走 5.8 米，
          // 而喊话距离最远 10 米 —— 实测她走到 4.46 米就超时掉头了，玩家根本没被"盯上"。
          goTo(p, dt, CHASE_STEP);               // 转向由 nav.step 负责，这里不要重复
          setTeacherWalking(lady, true, CHASE_STEP, dt);
        } else {
          // 已经够近了：站住，正面盯着。只有站定之后才开始计时。
          watchT -= dt;
          turnTo(yawTo(dx, dz), dt);
          setTeacherWalking(lady, false, SPEED, dt);
          // 站定到跟前后弹一次对话。她走近的那段路不弹 ——
          // 一边走一边开口会显得像提前知道你要来。
          // visitTalked 必须一起判：一次进食堂只谈一次。少了这个判据，
          // 玩家谈完去二楼拿趟椅子再下楼，她会重新喊话→走近→再弹一遍
          // （实测 t≈+20s 真的又弹了一次）。
          if (!visitTalked && !talkedThisWatch && !player.sitting) startTalk();
          if (watchT <= 0) { phase = 'patrol'; path = []; repath = 0; stallT = 0; watchCd = WATCH_COOLDOWN; }
        }
      } else if (phase === 'talking') {
        // 等玩家选。她站着不动、看着玩家。对话关闭后由 endTalk 收尾；
        // 万一玩家没选就把对话关了（点外面 / 按 ESC），这里兜底回巡逻。
        turnTo(yawTo(p.x - lady.position.x, p.z - lady.position.z), dt);
        setTeacherWalking(lady, false, SPEED, dt);
        if (!showDialogue || !dialogueOpen()) { endTalk(); }
      } else if (phase === 'toKitchen') {
        // 走到后厨第一个点位就算"到了"。A* 会在门边自己把门推开。
        // 原来这里要求走完 KITCHEN_ROUTE 全部 3 个点才切 inKitchen，
        // 实测从大厅东端过去要 28 秒 —— 玩家会以为她迷路了。
        // 步速用 RUN_SPEED：灶上还炖着东西，她是一路小跑回去的。
        // 用巡逻步速 1.45 慢慢挪过去，看着就不像"有事"。
        const arrived = goTo(KITCHEN_ROUTE[0], dt, RUN_SPEED);
        faceTravel(dt);
        setTeacherWalking(lady, true, RUN_SPEED, dt);
        if (arrived) {
          phase = 'inKitchen'; awayT = KITCHEN_STAY;
          kitchenWp = 1; path = []; repath = 0; stallT = 0;
        } else if (stallT > STALL_LIMIT) {
          // 真的走不过去（门被锁 / 位置被顶到格子外）才放弃，别原地站桩。
          phase = 'toHall'; path = []; repath = 0;
          stallT = 0;
        }
      } else if (phase === 'inKitchen') {
        // 在后厨里也在灶台和案板之间走动，不是站着不动 9 秒。
        awayT -= dt;
        const arrived = goTo(KITCHEN_ROUTE[kitchenWp], dt, SPEED * 0.85);
        faceTravel(dt);
        setTeacherWalking(lady, !arrived, SPEED * 0.85, dt);
        if (arrived) {
          kitchenWp = kitchenWp + 1 >= KITCHEN_ROUTE.length ? 1 : kitchenWp + 1;
          path = []; repath = 0;
        }
        if (awayT <= 0) {
          phase = 'toHall'; path = []; repath = 0;
          kitchenWp = 0;
          stallT = 0;
          // 这句必须在她"在后厨处理完事、正要回大厅"这一刻说 ——
          // 用户原话："你得等他到了后厨处理完事情才能跳他把火调小了吧"。
          // 原来是等走回大厅才说，时间线是"跑回去 → 忙活 → 走回来 → 火关小了"，
          // 因果倒置：人都离开灶台了才报告火关小了。
          speak(LINE_BACK);
        }
      } else {
        // toHall：从后厨走回大厅。
        // 原来固定走回 PATROL[wp] —— wp 是她进后厨前停在哪，可能是大厅最南端
        // (-57.5, 26.1)，一趟要 20 多秒，实测 toHall 占了整轮 28% 的时间，
        // 玩家看着就是"她老在路上"。现在回离后厨门最近的那个巡逻点，
        // 出厨房 4 米就重新开始干活。
        const arrived = goTo(PATROL[returnWp], dt);
        faceTravel(dt);
        setTeacherWalking(lady, true, SPEED, dt);
        if (arrived || stallT > STALL_LIMIT) {
          phase = 'patrol'; kitchenT = KITCHEN_PERIOD; path = []; repath = 0;
          stallT = 0;
          wp = returnWp;
          // 刚从后厨出来也别立刻开骂：玩家可能正贴着她站在门口，
          // 一出门就"又是你"会显得她像专门蹲点（实测 t=91.3s 回到 patrol、
          // t=91.4s 就切 watching，中间只隔一帧）。
          watchCd = WATCH_COOLDOWN;
        }
      }

      // ---- 看人 ----
      const dist = Math.hypot(p.x - lady.position.x, p.z - lady.position.z);
      // 盯人时一直看着玩家（不受视距限制），否则按视距决定要不要转头。
      const looking = phase === 'watching' || dist < SIGHT;
      setTeacherLookAt(lady, looking ? p : null, dt);
      if (heatCd > 0 || player.sitting || Math.abs(p.y - FLOOR_Y) > 1.6) return;
      // 去后厨 / 在后厨 / 从后厨回大厅的时候她顾不上管人。
      // 原来不拦这一步，实测 t=38.8s 刚切到 toKitchen、t=38.9s 就又被玩家吸进
      // watching，盯完回 patrol 后 kitchenT 重新数 32 秒 —— 玩家只要赖在大厅，
      // 她永远进不了后厨，"每 32 秒离开 9 秒"这个通行窗口直接不存在。
      // toHall 也必须拦：她从后厨出来要先穿过门洞走到大厅东端（-43, 9.7），
      // 这一路正好从玩家眼前过，不拦就会在门口被截住 —— 实测 t=81.0s
      // toHall 在 (-43.04, 9.74) 被打断，回岗台词所在的"到达"分支永远走不到。
      if (phase === 'toKitchen' || phase === 'inKitchen' || phase === 'toHall') return;
      if (watchCd > 0) return;
      // 看得见（视锥内，最远 16 米）或者听得见（13 米内，绕到背后也算）——
      // 用户要求「加强视线范围和听声音并且能较远进行对话」。
      // 原来只判视锥，玩家站在她背后两米她都当没看见。
      if (!withinNotice(p)) return;
      // 她只对食堂里的人发火。玩家在食堂外时连可疑度都不加：
      // 台词既然按"食堂内才播"处理了，那就不能再出现"没看见任何提示、
      // 可疑度却涨了"的情况 —— 那比全校广播还难理解。
      if (!inCanteen(p)) return;
      shout();
    },
    // 搜捕结束后 3 秒被 game.js 调用：直接拎回大厅原位。
    // 她追人时会跑出食堂（A* 走门洞、上楼梯都不可靠），
    // 而且 pinToFloor 会把 y 钉死在 0.03 —— 上了二楼也会被拽回一楼。
    goHome() {
      phase = 'patrol'; wp = 0; pauseT = 0;
      kitchenT = KITCHEN_PERIOD; awayT = 0; watchT = 0; watchCd = 0; heatCd = 3;
      path = []; repath = 0; kitchenWp = 0; stallT = 0; returnWp = 0;
      raidT = 0; raidPath = []; raidRepath = 0;
      leavingT = 0;
      lady.position.set(-52.5, FLOOR_Y, LANE_Z);
      lady.rotation.y = Math.PI;
      body.vel.set(0, 0, 0);
      body.pos.set(-52.5, FLOOR_Y, LANE_Z);
      body.onGround = true;
      nav.clearCache();
      pinToFloor();
    },
    reset() {
      phase = 'patrol'; wp = 0; pauseT = 0;
      kitchenT = KITCHEN_PERIOD; awayT = 0; watchT = 0; watchCd = 0; heatCd = 3; sayCount = 0;
      talkedThisWatch = false;
      path = []; repath = 0; kitchenWp = 0; stallT = 0; returnWp = 0;
      raidT = 0; raidPath = []; raidRepath = 0;
      // 触发式台词的冷却 / 一次性标记也要清。
      // 但 firstSaid / chairSaid 保留 —— 读档重来之后"第一次进食堂""第一次搬椅子"
      // 不该再演一遍，那两句是引导用的。
      kitchenCd = 0; seatCd = 0;
      leavingT = 0; chairDownSaid = false; wasCarryingUpstairs = false;
      wasInside = false; wasInKitchen = false; wasSitting = false; wasCarrying = false;
      visitTalked = false; wasInBuilding = false; visitShouted = false;
      nav.clearCache();
      lady.position.set(-52.5, FLOOR_Y, LANE_Z);
      lady.rotation.y = Math.PI;
      pinToFloor();
    },
    // 全校搜捕：由 game.js 统一调用，她离开岗位追人。
    raid(silent = true, raidSeconds = 0) {
      raidT = Math.max(raidT, raidSeconds > 0 ? raidSeconds : 20);
      raidPath = [];
      raidRepath = 0;
      path = [];
      repath = 0;
      watchT = 0;
      watchCd = 0;
      if (!silent && inCanteen(player.body.pos)) notify('食堂阿姨：广播都喊了，你还敢在这儿晃？');
    },
    getState() {
      return {
        x: lady.position.x,
        z: lady.position.z,
        yaw: lady.rotation.y,
        phase,
        inKitchen: phase === 'inKitchen',
        kitchenIn: Math.max(0, kitchenT),
        awayLeft: Math.max(0, awayT),
        watchLeft: Math.max(0, watchT),
        watchCooldown: Math.max(0, watchCd),
        heatCooldown: Math.max(0, heatCd),
        sayCount,
        raidT,
        // 调试用：触发式台词的状态。
        firstSaid,
        chairSaid,
        talked: talkedThisWatch,
        visitTalked,
        leaving: Math.max(0, leavingT),
        chairDownSaid,
        kitchenCd: Math.max(0, kitchenCd),
        seatCd: Math.max(0, seatCd),
        // 调试用：当前路径还剩几个点、下一个点在哪。定位"卡在门口"时看这个。
        pathLeft: path.length,
        next: path[0] ? { x: path[0].x, y: path[0].y, z: path[0].z } : null,
        // 对话状态：探针要区分"谈过话"和"没谈过"两条搬椅子分支。
        talkedProperly,
        chairExcused,
        visitTalked,
        visitShouted,
      };
    },
  };
}
