/** Shared role backlog: the proposal stage describes a missing recipe; build stage may execute only reviewed recipes. */
import {workerCatalog} from "./catalog.ts";
import {catalogLink} from "./catalog-links.ts";
import {hasCatalogueRecipe,legacyCatalogueRecipeIds} from "./catalogue-builder.ts";
export function catalogueBuildQueue(verified:readonly string[]=[]){
  return workerCatalog().map(role=>{
    const base={role:role.id,task:role.taskKinds[0],group:role.group,specialization:role.specialization,capabilityGaps:[...role.requiredCapabilities]};
    if(legacyCatalogueRecipeIds().includes(role.id))return {...base,state:"legacy-review" as const,reason:"prior factory recipe; not new"};
    if(catalogLink(role.id)?.mode==="registry-adapter")return {...base,state:"linked-adapter" as const,reason:"existing adapter; not counted as new"};
    if(verified.includes(role.id))return {...base,state:"candidate-verified" as const,reason:"exact packages and fixtures reviewed"};
    if(hasCatalogueRecipe(role.id))return {...base,state:"queued" as const,reason:"reviewed recipe available; missing verified package"};
    return {...base,state:"held" as const,reason:"requires reviewed executable recipe and separate fixtures; proposal alone not executable"};
  });
}
