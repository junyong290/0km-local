// Node's stripped TypeScript loader needs the same relative .ts and JSON
// resolution used by Vite when importing dressers in the GLB tests.
import {registerHooks} from 'node:module'

registerHooks({
  resolve(specifier,context,next){
    try { return next(specifier,context) }
    catch(error){
      if(error.code!=='ERR_MODULE_NOT_FOUND' || !specifier.startsWith('.'))throw error
      return next(specifier+'.ts',context)
    }
  },
  load(url,context,next){
    if(url.endsWith('.json'))return next(url,{...context,importAttributes:{type:'json'}})
    return next(url,context)
  },
})
