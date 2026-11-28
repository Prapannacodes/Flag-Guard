import { NotFoundError } from '../../utils/errors.js';
import { flagsmithClient as defaultClient } from './flagsmithClient.js';

export function createDiscoveryService(client = defaultClient) {
  async function listOrganisations() {
    return client.fetchAllPages('/api/v1/organisations/');
  }

  async function listProjects(organisationId = null) {
    const query = organisationId ? `?organisation=${encodeURIComponent(organisationId)}` : '';
    return client.fetchAllPages(`/api/v1/projects/${query}`);
  }

  async function listEnvironments(projectId = null, preloadedProjects = null) {
    if (projectId !== null && projectId !== undefined) {
      return client.fetchAllPages(
        `/api/v1/environments/?project=${encodeURIComponent(projectId)}`
      );
    }

    // Flagsmith's /api/v1/environments/ endpoint requires the ?project= parameter
    const projects = preloadedProjects || (await listProjects());
    if (projects.length === 0) {
      return [];
    }

    const perProjectEnvs = await Promise.all(
      projects.map((project) =>
        client.fetchAllPages(`/api/v1/environments/?project=${encodeURIComponent(project.id)}`)
      )
    );

    return perProjectEnvs.flat();
  }

  async function findEnvironment(environmentIdentifier, preloadedProjects = null) {
    const target = String(environmentIdentifier).trim();
    const environments = await listEnvironments(null, preloadedProjects);

    const matched = environments.find(
      (env) => String(env.id) === target || env.api_key === target
    );

    if (!matched) {
      throw new NotFoundError(
        `Environment '${target}' was not found in Flagsmith.`,
        'ENVIRONMENT_NOT_FOUND'
      );
    }

    return matched;
  }

  async function findEnvironments(environmentIdentifiers, preloadedProjects = null) {
    const environments = await listEnvironments(null, preloadedProjects);
    const resolved = [];
    const missing = [];

    for (const identifier of environmentIdentifiers) {
      const target = String(identifier).trim();
      const matched = environments.find(
        (env) => String(env.id) === target || env.api_key === target
      );
      if (!matched) {
        missing.push(target);
      } else {
        resolved.push(matched);
      }
    }

    if (missing.length > 0) {
      throw new NotFoundError(
        `Environment(s) not found in Flagsmith: ${missing.join(', ')}.`,
        'ENVIRONMENT_NOT_FOUND'
      );
    }

    return resolved;
  }

  return {
    listOrganisations,
    listProjects,
    listEnvironments,
    findEnvironment,
    findEnvironments
  };
}

export const discoveryService = createDiscoveryService();
