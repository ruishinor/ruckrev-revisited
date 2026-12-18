// A Blender-built character (see game/art) driven by the procedural MotionDriver, with
// the ruck for its pack weight on its back.
import * as THREE from 'three';
import { instantiateCharacter, instantiateRuck } from '../assets';
import { MotionDriver, type MotionInput } from './motion';
import { HumanRig } from './rig';

const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();

export class HumanBody {
  readonly rig: HumanRig;
  readonly motion: MotionDriver;
  /** Where the team flag pole goes: the ruck's top corner (or the back, without a ruck). */
  readonly flagSocket: THREE.Object3D;
  /** Model-space rest position of the lower back (where a carried body folds). */
  private readonly foldRest: THREE.Vector3;

  static create(id: string, team: number | null, packLb: number | null): HumanBody | null {
    const model = instantiateCharacter(id, team);
    return model ? new HumanBody(model, packLb) : null;
  }

  private constructor(
    readonly model: THREE.Object3D,
    packLb: number | null,
  ) {
    this.rig = new HumanRig(model);
    this.motion = new MotionDriver(this.rig);
    const socket = model.getObjectByName('socket_ruck');
    let mount: THREE.Object3D | null = null;
    if (socket && packLb !== null) {
      const r = instantiateRuck(packLb);
      if (r) {
        socket.add(r.ruck);
        mount = r.mount;
      }
    }
    this.flagSocket = mount ?? socket ?? model;
    this.foldRest = this.rig.restModelPos('spine_01')?.clone() ?? new THREE.Vector3(0, 1, 0);
  }

  update(i: MotionInput) {
    this.motion.update(i);
  }

  /**
   * Fireman's carry: lay `rider` across this body's shoulders, belly down, head toward
   * the carrier's left and legs on the right under the carrier's raised right arm.
   * `carrierRoot` and `riderRoot` are the objects whose transforms place each body.
   */
  placeRider(rider: HumanBody, carrierRoot: THREE.Object3D, riderRoot: THREE.Object3D) {
    const neck = this.rig.bone('neck_01') ?? this.rig.bone('spine_03');
    if (!neck) return;
    neck.updateWorldMatrix(true, false);
    _p.setFromMatrixPosition(neck.matrixWorld);
    carrierRoot.getWorldQuaternion(_q);
    _x.set(0, 0, -1).applyQuaternion(_q); // rider's left points to the carrier's back
    _y.set(1, 0, 0).applyQuaternion(_q); // rider's head toward the carrier's left
    _z.set(0, -1, 0); // belly down on the shoulders
    _m.makeBasis(_x, _y, _z);
    riderRoot.quaternion.setFromRotationMatrix(_m);
    // lower back resting on top of the shoulders, just behind the neck
    _p.addScaledVector(UP, 0.1);
    _z.set(0, 0, 1).applyQuaternion(_q);
    _p.addScaledVector(_z, -0.09);
    riderRoot.position.copy(_p).sub(_y.copy(rider.foldRest).applyQuaternion(riderRoot.quaternion));
  }
}
