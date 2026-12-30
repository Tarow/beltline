import { Parser } from '@etothepii/satisfactory-file-parser';
import type { GameObject } from '../../src/save/extract';
import type { FakeSave } from './fakeSave';

const LEVEL = 'Persistent_Level';
/** The numbers of game version 1.2, which decide how the parser reads everything else. */
const SAVE_VERSION = 58;
const HEADER = {
  saveHeaderType: 14,
  saveVersion: SAVE_VERSION,
  buildVersion: 481836,
  mapName: LEVEL,
  mapOptions: '',
  sessionName: 'Test world',
  playDurationSeconds: 60,
  saveDateTime: '1766000000000',
  sessionVisibility: 0,
  saveName: 'test',
  fEditorObjectVersion: 40,
  rawModMetadataString: '',
  isModdedSave: 0,
  saveIdentifier: 'test',
  partitionEnabledFlag: true,
  consistencyHashBytes: { isValid: false },
  creativeModeEnabled: false,
};
const OBJECT_VERSION = {
  saveObjectVersionDataVersion: 0,
  packageFileVersion: { ue4Version: 522, ue5Version: 1017 },
  licenceVersion: 3,
  engineVersion: { major: 5, minor: 6, patch: 1, changelist: 1, branch: '' },
  customVersionContainer: { versions: [] },
};
const COMPRESSION = {
  chunkHeaderVersion: 572662306,
  packageFileTag: 2653586369,
  maxUncompressedChunkContentSize: 131072,
  compressionAlgorithm: 3,
};

function toProperty(name: string, { value }: { value?: unknown }) {
  const type = typeof value === 'number' ? 'FloatProperty' : 'ObjectProperty';
  if (typeof value !== 'number' && !(value && typeof value === 'object' && 'pathName' in value))
    throw new Error(`Only numbers and references can be written, and ${name} is neither`);
  return { type, name, propertyTagType: { name: type, children: [] }, value };
}
function toSaved({ typePath, instanceName, transform, parentEntityName = '', properties = {} }: GameObject) {
  const isPlaced = !!transform;
  return {
    typePath,
    rootObject: LEVEL,
    instanceName,
    flags: 8,
    type: isPlaced ? 'SaveEntity' : 'SaveComponent',
    parentEntityName,
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, value]) => [name, toProperty(name, value as object)]),
    ),
    specialProperties: { type: 'EmptySpecialProperties' },
    trailingData: [],
    saveCustomVersion: SAVE_VERSION,
    shouldMigrateObjectRefsToPersistent: false,
    ...(isPlaced
      ? {
          needTransform: true,
          wasPlacedInLevel: false,
          parentObject: { levelName: LEVEL, pathName: '' },
          transform: { ...transform, scale3d: { x: 1, y: 1, z: 1 } },
          components: [],
        }
      : {}),
  };
}

/** The bytes of a small save, in the format of the game. */
export function writeSave({ objects }: FakeSave): Buffer {
  const level = {
    name: LEVEL,
    objects: objects.map(toSaved),
    collectables: [],
    writesDestroyedActorsInTOCBlob: true,
    destroyedActorsMap: {},
  };
  const save = {
    name: 'test',
    header: HEADER,
    saveBodyValidation: { grids: {} },
    levels: { [LEVEL]: level },
    compressionInfo: COMPRESSION,
    objectVersionData: OBJECT_VERSION,
  };
  const parts: Uint8Array[] = [];
  const add = (part: Uint8Array) => void parts.push(part);
  Parser.WriteSave(save as never, add, add);
  return Buffer.concat(parts);
}
