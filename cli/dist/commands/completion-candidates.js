import { BACKEND_FRAMEWORK_LANGUAGE_ALIASES, BACKEND_FRAMEWORKS, } from "../backend-frameworks/registry.js";
import { BACKEND_LANGUAGES } from "../backend-languages/registry.js";
import { FRONTEND_FRAMEWORKS } from "../frontend-frameworks/registry.js";
import { DATABASE_FRAMEWORKS, PRESET_RESOURCE_TYPES, RESOURCE_FILTER_TYPE_VALUES, } from "../types/index.js";
import { CONNECT_HOSTS } from "../utils/agent-connect.js";
import { OPTIONAL_INFRA_SERVICES } from "../utils/constants.js";
import { PROJECT_TEMPLATES } from "../utils/project-templates.js";
import { resourceTypeValues } from "../utils/resource-type-list.js";
import { addableToolIds } from "../utils/tool-catalog.js";
import { SUPPORTED_SHELLS } from "./completion-shells.js";
import { DEMO_DESCRIPTION, DEMO_OPTIONS } from "./help.js";
/**
 * The positional argument of a command, keyed by the command path (`"agent sessions"`). Only the
 * commands whose argument names something in the current project are listed.
 */
const POSITIONALS = {
    help: "commands",
    up: "stacks-and-resources",
    stack: "stacks",
    restart: "resources",
    logs: "resources",
    run: "resources",
    wait: "resources",
    open: "resources",
    "agent sessions": "resources",
};
/**
 * Fixed values not declared in Commander argument choices, from the registries the commands
 * validate against. Do not duplicate a list of accepted values here.
 */
const POSITIONAL_VALUES = {
    connect: [...CONNECT_HOSTS],
    "config enable-infra": [...OPTIONAL_INFRA_SERVICES],
    "config disable-infra": [...OPTIONAL_INFRA_SERVICES],
    "tool add": addableToolIds(),
};
/**
 * Command-specific flag values, including overrides of the default value lists.
 *
 * `flisk resource` creates a resource and accepts `RESOURCE_CREATE_TYPE_VALUES` plus `sdk`,
 * while `flisk resources` filters the resources of the project and accepts
 * resource creation presets and stored types, including `library` and
 * `migrator`. The completion offers exactly what the command accepts, so it never suggests a type
 * the command rejects.
 */
const COMMAND_VALUES = {
    resources: { "--type": [...RESOURCE_FILTER_TYPE_VALUES] },
    completion: { "--shell": [...SUPPORTED_SHELLS] },
    doctor: { "--scope": ["project", "machine"] },
    create: {
        "--runtime": ["local", "docker"],
        "--starter": Object.keys(PROJECT_TEMPLATES),
    },
};
/**
 * The values of the flags that depend on the `--type` of the command line.
 *
 * `--framework` exists for a frontend, a backend, a database and each preset type (queue, storage), and the framework ids
 * are disjoint, so the completion offers the frameworks of the type the user asked for. `--language`
 * belongs to a backend, so it offers the languages only for that type.
 */
const TYPE_VALUES = {
    "--framework": {
        byType: {
            frontend: Object.keys(FRONTEND_FRAMEWORKS),
            // The aliases (`fastapi`) are values `--framework` accepts, so completion offers them too (#548).
            backend: [
                ...Object.keys(BACKEND_FRAMEWORKS),
                ...Object.keys(BACKEND_FRAMEWORK_LANGUAGE_ALIASES),
            ],
            database: [...DATABASE_FRAMEWORKS],
            ...Object.fromEntries(Object.entries(PRESET_RESOURCE_TYPES).map(([type, { frameworks }]) => [
                type,
                [...frameworks],
            ])),
        },
        // `flisk resource` creates a backend unless the user asks for another type.
        fallback: [
            ...Object.keys(BACKEND_FRAMEWORKS),
            ...Object.keys(BACKEND_FRAMEWORK_LANGUAGE_ALIASES),
        ],
    },
    "--language": {
        byType: { backend: Object.keys(BACKEND_LANGUAGES) },
        fallback: Object.keys(BACKEND_LANGUAGES),
    },
};
function toOptions(options) {
    return options
        .filter((option) => typeof option.long === "string")
        .map((option) => ({
        flag: option.long,
        description: option.description,
        takesValue: option.required || option.optional,
    }));
}
/**
 * The help command of the program.
 *
 * Commander adds it to the program itself, so the name, the description and the aliases are the
 * ones the CLI registers. The help flag is offered as well: `flisk help --help` prints the help of
 * the program, exactly like the help flag of every other command.
 */
function helpCommandOf(program) {
    const internals = program;
    const help = internals._getHelpCommand?.();
    if (!help)
        return undefined;
    const helpOption = internals._getHelpOption?.();
    return {
        name: help.name(),
        aliases: help.aliases(),
        description: help.description(),
        options: helpOption ? toOptions([helpOption]) : [],
        subcommands: [],
        positional: "commands",
    };
}
function toCompletionCommand(command, path) {
    const optionValues = COMMAND_VALUES[path];
    const argument = command.registeredArguments[0];
    const positionalValues = POSITIONAL_VALUES[path] ?? argument?.argChoices;
    const positional = POSITIONALS[path] ?? (positionalValues?.length ? "fixed-values" : undefined);
    return {
        name: command.name(),
        aliases: command.aliases(),
        description: command.description(),
        options: toOptions(command.options),
        subcommands: command.commands.map((subcommand) => toCompletionCommand(subcommand, `${path} ${subcommand.name()}`)),
        ...(positional ? { positional } : {}),
        ...(argument ? { argument: argument.name() } : {}),
        ...(argument?.variadic ? { variadic: true } : {}),
        ...(optionValues ? { optionValues } : {}),
        ...(positionalValues ? { positionalValues } : {}),
    };
}
/** The boot-time demo command is not a registered Commander command. */
function demoCompletionCommand() {
    return {
        name: "demo",
        aliases: [],
        description: DEMO_DESCRIPTION,
        options: DEMO_OPTIONS.flatMap(([usage, description]) => (usage.match(/--?[\w-]+/g) ?? [])
            .filter((flag) => flag !== "--project")
            .map((flag) => ({ flag, description, takesValue: usage.includes("<") }))),
        subcommands: [],
        // parseDemoRootOptions reads `demo` as the template, so any other --template value is a conflict.
        optionValues: { "--template": ["demo"] },
    };
}
/**
 * Reads the completion candidates from the CLI: the registered commands with their flags, the
 * global flags of the root program, and the value lists of the framework, language and
 * resource-type registries.
 */
export function buildCompletionCandidates(program) {
    const help = helpCommandOf(program);
    const helpOption = program._getHelpOption?.();
    return {
        commands: [
            ...(help ? [help] : []),
            demoCompletionCommand(),
            ...program.commands.map((command) => toCompletionCommand(command, command.name())),
        ],
        globalOptions: [...toOptions(program.options), ...(helpOption ? toOptions([helpOption]) : [])],
        values: {
            "--type": resourceTypeValues("create"),
        },
        typeValues: TYPE_VALUES,
    };
}
