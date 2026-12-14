import { Mesh, Vector3, type Camera, type Object3D } from 'three'

// Capture the rig in its bind pose, before starting the mixer. Outfit bounds
// in atelier GLBs are in model coordinates, including the tips of ears/hats.
export function headAnchor(model: Object3D) {
  const head = model.getObjectByName('Head') ?? model
  const height = Number(model.getObjectByName('Study_rig')?.userData.height) || 1.88
  const rest = model.worldToLocal(head.getWorldPosition(new Vector3()))
  const offset = new Vector3()
  const bindTop = (y:number) => head.worldToLocal(model.localToWorld(new Vector3(rest.x,y,rest.z)))
  const origin = bindTop(height), up = bindTop(height + 1).sub(origin)
  function fit() {
    let top = height
    model.traverseVisible(n => {
      if (!(n instanceof Mesh)) return
      if (!n.geometry.boundingBox) n.geometry.computeBoundingBox()
      top = Math.max(top,n.geometry.boundingBox?.max.y ?? 0)
    })
    offset.copy(origin).addScaledVector(up, top - height + .045)
  }
  fit()
  return { fit, top: (out:Vector3) => out.copy(offset).applyMatrix4(head.matrixWorld) }
}

export type Anchor = ReturnType<typeof headAnchor>
export type Project = (camera: Camera, find: (anchor:string)=>Anchor|undefined,
  blocked: (origin:Vector3, direction:Vector3, length:number)=>boolean) => void
