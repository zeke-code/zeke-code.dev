---
title: "Integrating Testcontainers in CI with GKE Autopilot runners"
description: "Integrating Testcontainers in CI pipelines when your Kubernetes cluster is under strict security constraints"
date: 2026-12-26
---

We were tired of H2. It stopped being enough for integration tests in our Java Spring Boot microservices. So we thought about switching to [Testcontainers](https://testcontainers.com/). 
Sounds easy, right? Not really.

The library needs a Docker daemon to spin up ephemeral services during a build. Docker daemon needs low-level permissions to handle containers.
You could use a DinD (Docker-in-Docker) image to run your integration tests and call it a day; but what if, due to security constraints, you **aren't allowed** 
to have a runner with root permissions or low-level permissions?

**Our CI/CD runners ran on GKE Autopilot**. *Well, we can use **Docker-in-gVisor** in that case, right?* Yes, but it will turn into a mess very quickly.

DinD on Autopilot with gVisor is still a pain to work with. 
Internal DNS resolution stops working reliably inside the nested containers, traffic between your test runner and the ephemeral services gets flaky, your integration tests
become slower due to the gVisor sandbox; it's not really worth the headache.

What do we do then? We needed to:
- Have integration tests work with Testcontainers default behaviour on developers' machines
- Have the same integration tests work with no hassle in CI/CD, without them being able to create containers
- Avoid creating a VM with root access and a Docker Daemon installed just for these tests
- Avoid sandboxing with gVisor or other sandboxes to not slow our pipelines down

## Resolution

Every modern CI/CD platform running on Kubernetes already knows how to run sidecar/service containers alongside your build job safely and unprivileged. 
We just needed our tests to be smart enough to know *where* they were running:

- **On a developer's machine:** Spin up real Docker containers via Testcontainers as usual.
- **In CI/CD (`CI=true`):** Skip Testcontainers completely and connect to the database sidecars already running in the pod.

And we wanted developers to opt into this with a single line of code.

### The Developer Experience

Here is what an integration test ends up looking like:

```java
@SpringBootTest
@ActiveProfiles("test")
@WithTestContainer({ContainerType.POSTGRESQL, ContainerType.MONGODB})
class OrderServiceIntegrationTest {
    // Normal integration tests...
}
```

That's it. To make `@WithTestContainer` work without loading databases a test doesn't need, we built three pieces: an enum, a custom annotation, and a Spring `ImportSelector`.


### `ContainerType`

List of supported containers for our tests.

```java
public enum ContainerType {
  POSTGRESQL,
  MONGODB
  // Easy to extend later with KAFKA, REDIS, etc.
}
```

### `WithTestContainer`

The annotation we actually slap onto our test classes. 
The key line here is `@Import(TestContainerConfigSelector.class)`; it tells Spring to inspect whichever `ContainerType` values we passed in and dynamically load only the configs that test needs.

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Import(TestContainerConfigSelector.class)
public @interface WithTestContainer {
  ContainerType[] value();
}
```

### `TestContainerConfigSelector`

`TestContainerConfigSelector` inspects the annotation and dynamically imports only the configuration classes requested by that test:

```java
public class TestContainerConfigSelector implements ImportSelector {

  @Override
  public String[] selectImports(AnnotationMetadata importingClassMetadata) {
    Map<String, Object> attributes =
        importingClassMetadata.getAnnotationAttributes(WithTestContainer.class.getName());

    if (attributes == null || attributes.get("value") == null) {
      return new String[0];
    }

    ContainerType[] containerTypes = (ContainerType[]) attributes.get("value");
    List<String> imports = new ArrayList<>();

    for (ContainerType type : containerTypes) {
      switch (type) {
        case POSTGRESQL -> imports.add(PostgresConfig.class.getName());
        case MONGODB -> imports.add(MongoConfig.class.getName());
      }
    }

    return imports.toArray(new String[0]);
  }
}
```

### Local Mode vs CI mode

The actual magic happens inside each `@TestConfiguration` class. Spring Boot automatically maps the `CI` environment variable (which runners set to `true` out of the box) to the `ci` property. 
Combining that with `@ConditionalOnProperty` lets us cleanly fork the bean definitions.

Example of a config:

```java
@TestConfiguration(proxyBeanMethods = false)
public class PostgresConfig {

  /**
   * This could of course be implemented better.
   * To make it simple the version is hardcoded.
   */
  @Value("${postgres.version:19}")
  private String postgresVersion;

  /**
   * LOCAL MODE: CI env var is missing or false.
   * Starts a Testcontainer and auto-wires JDBC properties via @ServiceConnection.
   */
  @Bean
  @ServiceConnection
  @ConditionalOnProperty(name = "ci", havingValue = "false", matchIfMissing = true)
  public PostgreSQLContainer postgresContainer() {
    return new PostgreSQLContainer(DockerImageName.parse("postgres:" + postgresVersion));
  }

  /**
   * CI MODE: CI=true.
   * Skips Docker completely and builds a DataSource pointing to the CI sidecar container.
   */
  @Bean
  @ConditionalOnProperty(name = "ci", havingValue = "true")
  public DataSource providedDataSource() {
    String host = System.getenv().getOrDefault("POSTGRES_HOST", "localhost");
    String port = System.getenv().getOrDefault("POSTGRES_PORT", "5432");
    String database = System.getenv().getOrDefault("POSTGRES_DB", "postgres");
    String username = System.getenv().getOrDefault("POSTGRES_USER", "postgres");
    String password = System.getenv().getOrDefault("POSTGRES_PASSWORD", "postgres");

    String jdbcUrl = String.format("jdbc:postgresql://%s:%s/%s", host, port, database);

    return DataSourceBuilder.create()
        .url(jdbcUrl)
        .username(username)
        .password(password)
        .build();
  }
}
```

With 4 small classes we now have tests that adapt to the environment where they're run.

## Modifications in CI/CD

On the GitLab CI side, the setup mirrors what we did in Java: define the plumbing once, and let each microservice opt into only what it needs.

In our shared pipeline template, we expose the default connection environment variables so every microservice speaks the same language to its sidecars:

```yaml
variables:
  POSTGRES_HOST: postgres
  POSTGRES_IMAGE_TAG: 19-alpine
  POSTGRES_DB: postgres
  POSTGRES_USER: postgres
  POSTGRES_PASSWORD: ""
  POSTGRES_HOST_AUTH_METHOD: trust
  MONGO_HOST: mongo
  ```
  *(Note: GitLab's Kubernetes executor spins up service containers in the same Pod as the build job and wires up the hostname automatically, so `postgres` and `mongo` just resolve without any custom networking.)*

Then, inside a microservice's `.gitlab-ci.yml`, we simply attach the services that specific project actually needs on the jobs that run tests:

```yaml
include:
  - project: my-org/ci-templates
    file: /pipelines/java/microservice.yml

build:
  services:
    - postgres:${POSTGRES_IMAGE_TAG}
    # You could add other services here if needed!
    # - mongo:${MONGODB_IMAGE_TAG}
```

There could be other approaches to override service containers for a specific job in GitLab CI/CD; we chose this one because it fits us and is pretty simple.

## That's it, folks! Tradeoffs of this approach

You're done! You have Testcontainers running both locally and in Kubernetes runners, without fighting with DinD or a sandbox, and without using low-level permissions!

Like everything in software, this approach has benefits and drawbacks. Here's what you should be aware of:
1. **Shared database state in CI.** Locally, Testcontainers gives you a fresh container whenever you need one. In CI, every test class in the job hits the exact same sidecar instance. 
If one test leaves dirty data behind, the next test might randomly fail. Proper test isolation—like `@Transactional` rollbacks, cleaning tables between runs, or avoiding hardcoded IDs, is now strictly on you.
2. **You lose some Testcontainers functionalities.** You won't be able to use this approach if your tests rely on Testcontainers-specific features such as copying files into a running container,
executing commands inside it mid-test, or simulating crashes and restarts. The container in CI is static.
3. **One extra step when adding a new dependency.** Slapping `ContainerType.MONGODB` onto a test class makes it work locally right away, but someone still has to remember to add the matching 
service in your CI template. Forget to do that, and the pipeline will fail trying to reach a sidecar that isn't there. 

Other issues such as the version of our DB drifting between Java code and CI templates can be easily solved, but I'm trying to keep it short and simple here for the sake of this post!

If you read until the end, thank you! I hope you appreciated this and found it useful in any way <3
