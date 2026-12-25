<?php

declare(strict_types=1);

namespace Invoices;

final class App
{
    /** @var list<array{string, string, callable}> */
    private array $routes = [];

    public function __construct(\PDO $db, Clock $clock)
    {
        $db->setAttribute(\PDO::ATTR_ERRMODE, \PDO::ERRMODE_EXCEPTION);
        $db->setAttribute(\PDO::ATTR_DEFAULT_FETCH_MODE, \PDO::FETCH_ASSOC);
        Schema::create($db);
        $customers = new Customers($db, $clock);
        $invoices = new Invoices($db, $clock, $customers);

        $this->add('GET', '/customers', $customers->list(...));
        $this->add('POST', '/customers', $customers->create(...));
        $this->add('GET', '/customers/{id}', $customers->show(...));
        $this->add('GET', '/invoices', $invoices->list(...));
        $this->add('POST', '/invoices', $invoices->create(...));
        $this->add('GET', '/invoices/{id}', $invoices->show(...));
    }

    /** The handler gets the request and the id from the path, if there is one. */
    private function add(string $method, string $path, callable $handler): void
    {
        $this->routes[] = [$method, '#^' . str_replace('{id}', '(\d+)', $path) . '$#', $handler];
    }

    public function handle(Request $request): Response
    {
        try {
            $known = false;
            foreach ($this->routes as [$method, $pattern, $handler]) {
                if (!preg_match($pattern, $request->path, $match)) {
                    continue;
                }
                $known = true;
                if ($method === $request->method) {
                    return isset($match[1]) ? $handler($request, (int) $match[1]) : $handler($request);
                }
            }
            throw $known ? new Problem(405, 'This can\'t be done here') : new Problem(404, 'There is nothing here');
        } catch (Problem $problem) {
            return Response::json(['error' => $problem->getMessage()], $problem->status);
        }
    }
}
